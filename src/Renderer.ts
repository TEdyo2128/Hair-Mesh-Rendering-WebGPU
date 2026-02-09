import { Camera } from "./Camera"

// Shader para desenhar linhas
const shaderSource = `
  struct Uniforms {
    viewProjection: mat4x4<f32>,
  }
  @group(0) @binding(0) var<uniform> uniforms: Uniforms;

  struct VertexInput {
    @location(0) position: vec4<f32>,
    @location(1) color: vec3<f32>,
  }

  struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) color: vec3<f32>,
  }

  @vertex
  fn vs_main(input: VertexInput) -> VertexOutput {
    var output: VertexOutput;
    output.position = uniforms.viewProjection * vec4<f32>(input.position.xyz, 1.0);
    output.color = input.color;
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

  pipeline: GPURenderPipeline | null = null
  vertexBuffer: GPUBuffer | null = null
  uniformBuffer: GPUBuffer | null = null
  bindGroup: GPUBindGroup | null = null

  camera: Camera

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

  indexBuffer: GPUBuffer | null = null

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
      this.createPipeline()
      this.render()
  }

  async createAssets() {
    if (!this.device) return

    this.vertexBuffer = this.device.createBuffer({
      size: this.vertices.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true
    })
    new Float32Array(this.vertexBuffer.getMappedRange()).set(this.vertices)
    this.vertexBuffer.unmap()

    this.indexBuffer = this.device.createBuffer({
      size: this.indexes.byteLength,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true
    })
    new Uint16Array(this.indexBuffer.getMappedRange()).set(this.indexes)
    this.indexBuffer.unmap()

    this.uniformBuffer = this.device.createBuffer({
      size: 64,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    })
  }

  createPipeline() {
    if (!this.device || !this.uniformBuffer) return

    const shaderModule = this.device.createShaderModule({
      code: shaderSource
    })

    const vertexLayout: GPUVertexBufferLayout = {
      arrayStride: 24,
      attributes: [
        {
          shaderLocation: 0,
          offset: 0,
          format: 'float32x3'
        },
        {
          shaderLocation: 1,
          offset: 12,
          format: 'float32x3'
        }
      ]
    }

    this.pipeline = this.device.createRenderPipeline({
      layout: 'auto',
      vertex: {
        module: shaderModule,
        entryPoint: 'vs_main',
        buffers: [vertexLayout]
      },
      fragment: {
        module: shaderModule,
        entryPoint: 'fs_main',
        targets: [
          {
            format: this.format
          }
        ]
      },
      primitive: {
        topology: 'line-list',
      }
    })

    this.bindGroup = this.device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [{
        binding: 0,
        resource: {
          buffer: this.uniformBuffer
        }
      }]
    })
  }

  render () {
      if (!this.device || !this.context || !this.pipeline || !this.bindGroup || !this.vertexBuffer || !this.indexBuffer || !this.uniformBuffer) {
        return
      }

      // Atualiza camera na gpu
      this.device.queue.writeBuffer(this.uniformBuffer, 0, new Float32Array(this.camera.getMatrixData()))

      const commandEncoder = this.device.createCommandEncoder()
      const textureView = this.context.getCurrentTexture().createView()

      const renderPassDescriptor: GPURenderPassDescriptor = {
          colorAttachments: [{
              view: textureView,
              clearValue: { r: 0.1, g: 0.1, b: 0.15, a: 1 },
              loadOp: 'clear',
              storeOp: 'store',
          }]
      }

      const passEncoder = commandEncoder.beginRenderPass(renderPassDescriptor)
      passEncoder.setPipeline(this.pipeline)
      passEncoder.setBindGroup(0, this.bindGroup)
      passEncoder.setVertexBuffer(0, this.vertexBuffer)
      passEncoder.setIndexBuffer(this.indexBuffer, 'uint16')
      
      passEncoder.drawIndexed(18)
      passEncoder.end()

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