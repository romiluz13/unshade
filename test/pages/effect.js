// Our own small effect for test pages: one triangle over the screen whose shader shows the values it is given.
export function effect(values, times = 1, into) {
  const canvas = into ?? document.body.appendChild(document.createElement('canvas'));
  if (!into) { canvas.width = innerWidth; canvas.height = innerHeight; canvas.style.cssText = 'position:fixed;inset:0;z-index:-1'; }
  const gl = canvas.getContext('webgl');
  const names = ['t', ...Object.keys(values)];
  const sh = (type, text) => { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); return s; };
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, 'attribute vec2 a; void main(){gl_Position=vec4(a,0.,1.);}'));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, `precision highp float; ${names.map((n) => `uniform float ${n};`).join('')} void main(){gl_FragColor=vec4(fract(gl_FragCoord.x/90.+t),fract(${names.join('+')}),.5,1.);}`));
  gl.linkProgram(p); gl.useProgram(p);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const draw = (now) => {
    for (const n of names) gl.uniform1f(gl.getUniformLocation(p, n), n === 't' ? now / 1000 : values[n]);
    for (let i = 0; i < times; i++) gl.drawArrays(gl.TRIANGLES, 0, 3);
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}
