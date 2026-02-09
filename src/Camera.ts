import { mat4, vec3 } from "wgpu-matrix"

export class Camera {
    projectionMatrix = mat4.create()
    viewMatrix = mat4.create()
    viewProjectionMatrix = mat4.create()
    aspectRatio = 1

    position = vec3.create(0, 2, 8)
    target = vec3.create(0, 2, 0)
    up = vec3.create(0, 1, 0)

    constructor(aspectRatio: number) {
        this.aspectRatio = aspectRatio
        this.updateMatrices()
    }

    updateAspect(aspect: number) {
        this.aspectRatio = aspect
        this.updateMatrices()
    }

    updateMatrices() {
        // Matriz de projeção (FOV: 60, Near: 0.1, Far: 1000)
        mat4.perspective((60 * Math.PI / 180), this.aspectRatio, 0.1, 100, this.projectionMatrix)

        // Matriz de Visualização
        mat4.lookAt(this.position, this.target, this.up, this.viewMatrix)

        mat4.multiply(this.projectionMatrix, this.viewMatrix, this.viewProjectionMatrix)
    }

    getMatrixData(): Float32Array {
        return this.viewProjectionMatrix
    }
}