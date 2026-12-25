// A program with one triangle over the whole canvas, for pages that draw without a library.
window.fill = (gl, body, uniforms = '') => {
  const program = gl.createProgram();
  const three = gl instanceof WebGL2RenderingContext ? '#version 300 es\n' : '';
  const parts = three
    ? [`${three}in vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`, `${three}precision highp float; ${uniforms} out vec4 color; void main() { color = ${body}; }`]
    : ['attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }', `precision highp float; ${uniforms} void main() { gl_FragColor = ${body}; }`];
  [gl.VERTEX_SHADER, gl.FRAGMENT_SHADER].forEach((type, i) => { const s = gl.createShader(type); gl.shaderSource(s, parts[i]); gl.compileShader(s); gl.attachShader(program, s); });
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(p);
  gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  return program;
};
window.always = (draw) => { const go = (ms) => { draw(ms / 1000); requestAnimationFrame(go); }; requestAnimationFrame(go); };
