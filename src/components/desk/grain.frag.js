export const grainGLSL = /* glsl */`
uniform sampler2D tScene;     // final lit scene, display-referred (after tone mapping)
uniform sampler2D tDetail;    // R: 0 = full grain, 1 = keep crisp
uniform vec2  uRes;           // drawing-buffer size in px
uniform float uCell;          // dot pitch in drawing-buffer px
uniform float uSeed;          // static 0.0, or floor(time*8.0) for living grain
uniform float uAmount;        // 0..1 master
varying vec2 vUv;

vec3 h3(vec2 p){ vec3 q=vec3(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3)),dot(p,vec2(419.2,371.9)));
  return fract(sin(q+uSeed*1.37)*43758.5453); }
float luma(vec3 c){ return dot(c,vec3(.299,.587,.114)); }

void main(){
  vec3 src = texture2D(tScene,vUv).rgb;
  float keep = texture2D(tDetail,vUv).r;
  vec2 px = vUv*uRes/uCell, id = floor(px);

  // nearest jittered point => round, irregular dots instead of square pixels
  vec2 best=id; float bd=1e9; vec3 rnd=vec3(0.);
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec2 c=id+vec2(float(x),float(y)); vec3 r=h3(c);
    vec2 p=c+.5+(r.xy-.5)*.8; float d=dot(px-p,px-p);
    if(d<bd){bd=d;best=p;rnd=r;}
  }
  vec3 dot_ = texture2D(tScene,best*uCell/uRes).rgb;  // one colour per dot
  float L = luma(dot_);
  float Ln = L + (rnd.z-.5)*.10;                      // ragged tone boundaries

  // pigments: same brightness as the source, different hue
  float pick = fract(rnd.x*7.13+rnd.y*3.77);
  vec3 cool=vec3(.56,.92,1.62), warm=vec3(1.62,.92,.58), rose=vec3(1.38,.82,1.05);
  vec3 tint = pick<.56?cool : pick<.76?warm : pick<.90?rose : vec3(1.);
  vec3 mid = dot_*mix(vec3(1.),tint,.62)*(.80+.40*rnd.z);
  vec3 shadow = dot_*(.78+.44*rnd.z);
  vec3 paper = vec3(.905,.890,.870);

  vec3 g = mix(shadow,mid,smoothstep(.10,.26,Ln));
  g = mix(g, mix(dot_,paper,.75), smoothstep(.70,.74,Ln)); // flat, grain-free highlights
  float a = uAmount*mix(1.,.16,keep);
  gl_FragColor = vec4(mix(src,g,a),1.);
}`;
