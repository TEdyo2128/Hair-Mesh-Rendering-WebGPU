import { Camera } from "./Camera"
import { computeShaderSource } from "./HairComputeShader"

// Shader para desenhar linhas
const renderShaderSource = /* wgsl */`
  struct Uniforms {
    viewProjection: mat4x4<f32>,
  }
  @group(0) @binding(0) var<uniform> uniforms: Uniforms;

  struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) color: vec3<f32>,
  }

  @vertex
  fn vs_main(@location(0) position: vec4<f32>) -> VertexOutput {
    var output: VertexOutput;
    output.position = uniforms.viewProjection * vec4<f32>(position.xyz, 1.0);

    // cor baseada na altura
    let height = position.y / 4.0;
    output.color = mix(vec3f(0.2, 0.1, 0.0), vec3f(1.0, 0.9, 0.6), height); // castanho para loiro

    return output;
  }

  @fragment
  fn fs_main(@location(0) color: vec3<f32>) -> @location(0) vec4<f32> {
    return vec4<f32>(color, 1.0);
  }
`

export class Renderer {
  canvas: HTMLCanvasElement
  adapter: GPUAdapter | null = null
  device: GPUDevice | null = null
  context: GPUCanvasContext | null = null
  format: GPUTextureFormat = 'bgra8unorm'

  renderPipeline: GPURenderPipeline | null = null
  computePipeline: GPUComputePipeline | null = null

  guideMeshBuffer: GPUBuffer | null = null // input
  hairBuffer: GPUBuffer | null = null // output
  uniformBuffer: GPUBuffer | null = null
  computeParamsBuffer: GPUBuffer | null = null
  hairIndexBuffer: GPUBuffer | null = null

  renderBindGroup: GPUBindGroup | null = null
  computeBindGroup: GPUBindGroup | null = null

  camera: Camera

  // Configs do cabelo
  STRAND_COUNT = 10000
  SEGMENTS_PER_STRAND = 16

  vertices = new Float32Array([
    // Base (Triangulo de baixo)
    -1, 0, 1,   1, 0, 0, // Vértice 0 (Vermelho)
    1, 0, 1,   0, 1, 0, // Vértice 1 (Verde)
    0, 0, -1,   0, 0, 1, // Vértice 2 (Azul)

    // Topo (Triangulo de cima)
    -1, 4, 1,   1, 1, 0, // Vértice 3 (Amarelo)
    1, 4, 1,   0, 1, 1, // Vértice 4 (Ciano)
    0, 4, -1,   1, 0, 1, // Vértice 5 (Magenta)
  ])

  indexes = new Uint16Array([
    0, 1, 1, 2, 2, 0, // Base
    3, 4, 4, 5, 5, 3, // Topo
    0, 3, 1, 4, 2, 5  // Arestas verticais
  ])

  constructor(canvas: HTMLCanvasElement) {
      this.canvas = canvas
      this.camera = new Camera(canvas.width / canvas.height)
  }


  async init() {
      if (!navigator.gpu) {
          throw new Error('WebGPU não é suportado nesse navegador')
      }

      this.adapter = await navigator.gpu.requestAdapter({
          powerPreference: 'high-performance'
      })

      if (!this.adapter) {
          throw new Error('Nenhum adaptador GPU encontrado.')
      }

      this.device = await this.adapter.requestDevice()
      this.context = this.canvas.getContext('webgpu')
      
      if (!this.context || !this.device) {
          throw new Error('Erro de inicialização..')
      }

      this.format = navigator.gpu.getPreferredCanvasFormat()
      this.context.configure({
          device: this.device,
          format: this.format,
          alphaMode: 'premultiplied',
      })

      console.log('WebGPU inicializado com sucesso!', this.device.limits)

      await this.createAssets()
      this.createPipelines()
      this.render()
  }

  async createAssets() {
    if (!this.device) return

    this.guideMeshBuffer = this.device.createBuffer({
      size: this.vertices.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true
    })
    new Float32Array(this.guideMeshBuffer.getMappedRange()).set(this.vertices)
    this.guideMeshBuffer.unmap()

    // Tamanho = fios * segmentos * 4 floats (vec4) * 4 bytes
    const hairBufferSize = this.STRAND_COUNT * this.SEGMENTS_PER_STRAND * 4 * 4
    this.hairBuffer = this.device.createBuffer({
      size: hairBufferSize,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.STORAGE
    })

    const indexesPerStrand = this.SEGMENTS_PER_STRAND + 1 // para Primitive Restart
    const totalIndexes = this.STRAND_COUNT * indexesPerStrand

    const indexes = new Uint32Array(totalIndexes)

    let indexCounter = 0
    for (let i = 0; i < this.STRAND_COUNT; i++) {
      const startVertex = i * this.SEGMENTS_PER_STRAND

      for (let j = 0; j < this.SEGMENTS_PER_STRAND; j++) {
        indexes[indexCounter++] = startVertex + j
      }

      // adiciona Primitive Restart index
      indexes[indexCounter++] = 0xffffffff
    }

    this.hairIndexBuffer = this.device.createBuffer({
      size: indexes.byteLength,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true
    })
    new Uint32Array(this.hairIndexBuffer.getMappedRange()).set(indexes)
    this.hairIndexBuffer.unmap()

    // this.indexBuffer = this.device.createBuffer({
    //   size: this.indexes.byteLength,
    //   usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
    //   mappedAtCreation: true
    // })
    // new Uint16Array(this.indexBuffer.getMappedRange()).set(this.indexes)
    // this.indexBuffer.unmap()

    this.uniformBuffer = this.device.createBuffer({
      size: 64,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    })

    const paramsData = new Uint32Array([this.STRAND_COUNT, this.SEGMENTS_PER_STRAND, 0, 0]) // padding
    this.computeParamsBuffer = this.device.createBuffer({
      size: paramsData.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true
    })
    new Uint32Array(this.computeParamsBuffer.getMappedRange()).set(paramsData)
    this.computeParamsBuffer.unmap()
  }

  createPipelines() {
    if (!this.device || !this.guideMeshBuffer || !this.hairBuffer || !this.uniformBuffer || !this.computeParamsBuffer) return

    // -- COMPUTE PIPELINE --
    const computeModule = this.device.createShaderModule({
      code: computeShaderSource
    })

    this.computePipeline = this.device.createComputePipeline({
      layout: 'auto',
      compute: {
        module: computeModule,
        entryPoint: 'main'
      }
    })

    this.computeBindGroup = this.device.createBindGroup({
      layout: this.computePipeline.getBindGroupLayout(0),
      entries: [
        {
          binding: 0,
          resource: {
            buffer: this.computeParamsBuffer
          }
        },
        {
          binding: 1,
          resource: {
            buffer: this.guideMeshBuffer
          }
        },
        {
          binding: 2,
          resource: {
            buffer: this.hairBuffer
          }
        }
      ]
    })

    // -- RENDER PIPELINE --
    const renderModule = this.device.createShaderModule({
      code: renderShaderSource
    })

    this.renderPipeline = this.device.createRenderPipeline({
      layout: 'auto',
      vertex: {
        module: renderModule,
        entryPoint: 'vs_main',
        buffers: [{
          arrayStride: 16,
          attributes: [{
            shaderLocation: 0,
            offset: 0,
            format: 'float32x4'
          }]
        }]
      },
      fragment: {
        module: renderModule,
        entryPoint: 'fs_main',
        targets: [{
          format: this.format
        }]
      },
      primitive: {
        topology: 'line-strip',
        stripIndexFormat: 'uint32',
      }
    })

    this.renderBindGroup = this.device.createBindGroup({
      layout: this.renderPipeline.getBindGroupLayout(0),
      entries: [{
        binding: 0,
        resource: {
          buffer: this.uniformBuffer
        }
      }]
    })
  }

  render () {
      if (!this.device || !this.context || !this.renderPipeline || !this.computePipeline || !this.hairIndexBuffer) {
        return
      }

      // Atualiza camera na gpu
      this.device.queue.writeBuffer(this.uniformBuffer!, 0, new Float32Array(this.camera.getMatrixData()))

      const commandEncoder = this.device.createCommandEncoder()

      // gerar o cabelo
      const computePass = commandEncoder.beginComputePass()
      computePass.setPipeline(this.computePipeline)
      computePass.setBindGroup(0, this.computeBindGroup)

      computePass.dispatchWorkgroups(Math.ceil(this.STRAND_COUNT / 64))
      computePass.end()

      // desenha o cabelo
      const textureView = this.context.getCurrentTexture().createView()
      const renderPass = commandEncoder.beginRenderPass({
        colorAttachments: [{
          view: textureView,
          clearValue: { r: 0.1, g: 0.1, b: 0.15, a: 1 },
          loadOp: 'clear',
          storeOp: 'store'
        }]
      })

      renderPass.setViewport(0, 0, this.canvas.width, this.canvas.height, 0, 1)

      renderPass.setPipeline(this.renderPipeline)
      renderPass.setBindGroup(0, this.renderBindGroup)
      renderPass.setVertexBuffer(0, this.hairBuffer)

      renderPass.setIndexBuffer(this.hairIndexBuffer, 'uint32')

      const indexCount = (this.SEGMENTS_PER_STRAND + 1) * this.STRAND_COUNT
      renderPass.drawIndexed(indexCount)
      renderPass.end()

      // envia os comandos pra gpu
      this.device.queue.submit([commandEncoder.finish()])

      requestAnimationFrame(() => this.render())
  }

  public resize() {
      if (!this.canvas) return

      const devicePixelRatio = window.devicePixelRatio || 1
      const width = Math.floor(this.canvas.clientWidth * devicePixelRatio)
      const height = Math.floor(this.canvas.clientHeight * devicePixelRatio)
      
      if (this.canvas.width !== width || this.canvas.height !== height) {
          this.canvas.width = width
          this.canvas.height = height
          this.camera.updateAspect(width / height)

          console.log(`Redimensionado para: ${width}x${height}`)
      }
  }
}