let left = 540;
export function fullscreen(width, paint, name) {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width, height: 800 });
  canvas.style.cssText = `position:absolute;top:0;left:${left}px`;
  left = 0;
  document.body.append(canvas);
  const gl = canvas.getContext('webgl'), program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, 'attribute vec2 at; void main() { gl_Position = vec4(at, 0.0, 1.0); }'], [gl.FRAGMENT_SHADER, `precision highp float; uniform float t; void main() { vec2 p = gl_FragCoord.xy; gl_FragColor = vec4(${paint}, 1.0); } // ${name}`]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader);
  }
  gl.linkProgram(program); gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const at = gl.getUniformLocation(program, 't');
  const go = (ms) => { gl.uniform1f(at, ms / 1000); gl.drawArrays(gl.TRIANGLES, 0, 3); requestAnimationFrame(go); };
  requestAnimationFrame(go);
}
