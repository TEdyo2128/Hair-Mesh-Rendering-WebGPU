export class Renderer {
    canvas: HTMLCanvasElement
    adapter: GPUAdapter | null = null
    device: GPUDevice | null = null
    context: GPUCanvasContext | null = null
    format: GPUTextureFormat = 'bgra8unorm'

    constructor(canvas: HTMLCanvasElement) {
        this.canvas = canvas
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
       
        if (!this.context) {
            throw new Error('Falha ao obter o contexto do WebGPU.')
        }

        this.format = navigator.gpu.getPreferredCanvasFormat()
        this.context.configure({
            device: this.device,
            format: this.format,
            alphaMode: 'premultiplied',
        })

        console.log('WebGPU inicializado com sucesso!', this.device.limits)

        //inicia renderização
        this.render()
    }

    render () {
        if (!this.device || !this.context) return

        const commandEncoder = this.device.createCommandEncoder()
        const textureView = this.context.getCurrentTexture().createView()

        const renderPassDescriptor: GPURenderPassDescriptor = {
            colorAttachments: [{
                view: textureView,
                clearValue: { r: 0.1, g: 0.1, b: 0.15, a: 1.0 },
                loadOp: 'clear',
                storeOp: 'store',
            }]
        }

        const passEncoder = commandEncoder.beginRenderPass(renderPassDescriptor)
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

            console.log(`Redimensionado para: ${width}x${height}`)
        }
    }
}