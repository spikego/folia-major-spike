// src/utils/webglSupport.ts
// WebGL 能力探测（带缓存）。Android WebView 等环境可能不支持 WebGL：
// @paper-design/shaders 的组件在不支持时会在构造时抛错，把整棵渲染树炸掉
// （探索页黑屏、重新打开也不恢复——页签状态被持久化了）。所有着色器组件
// 挂载前必须先过这道闸，不支持时走各自的 CSS 降级路径。
//
// 探测不只看 getContext 是否返回：部分机器（老的 Mali/Adreno 驱动）上下文给得出来，
// 真编译着色器才失败。所以这里会把一个最小着色器真的编译一遍，编译通过才算支持。

let cached: boolean | null = null;

const PROBE_VERTEX = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }';
const PROBE_FRAGMENT = 'precision mediump float; void main() { gl_FragColor = vec4(0.0); }';

const compileProbe = (gl: WebGLRenderingContext): boolean => {
    const compile = (type: number, source: string) => {
        const shader = gl.createShader(type);
        if (!shader) return false;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        const ok = gl.getShaderParameter(shader, gl.COMPILE_STATUS) as boolean;
        gl.deleteShader(shader);
        return ok;
    };
    return compile(gl.VERTEX_SHADER, PROBE_VERTEX) && compile(gl.FRAGMENT_SHADER, PROBE_FRAGMENT);
};

export const isWebGLSupported = (): boolean => {
    if (cached !== null) return cached;
    try {
        const canvas = document.createElement('canvas');
        const gl = (canvas.getContext('webgl2') || canvas.getContext('webgl')) as WebGLRenderingContext | null;
        cached = Boolean(gl) && compileProbe(gl as WebGLRenderingContext);
        // 探测用的上下文立刻释放，不占 GPU 配额。
        gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
        cached = false;
    }
    return cached;
};
