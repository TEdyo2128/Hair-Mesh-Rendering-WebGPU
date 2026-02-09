import { Renderer } from './Renderer'
import './style.css'

document.querySelector<HTMLDivElement>('#app')!.innerHTML = `
  <canvas id="gpu-canvas"></canvas>
`

const canvas = document.querySelector<HTMLCanvasElement>('#gpu-canvas')!

// ajusta resolucao do canvas
canvas.width = window.innerWidth
canvas.height = window.innerHeight

const renderer = new Renderer(canvas)

window.addEventListener('resize', () => {
  renderer.resize()
})

renderer.init().catch((err: Error) => {
  console.error(err)

  document.body.innerHTML = `
    <h1>Erro: ${err.message}</h1>
  `
})