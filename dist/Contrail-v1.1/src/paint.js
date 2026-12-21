// Paint schemes in GLSL: a port of blender/paint.py (same scheme dicts, read from models/<id>.json).
// Works in "airframe space" (the jet root's local frame converted to Blender axes: x right, y forward, z up),
// so camouflage and panel lines stay continuous across the separately hinged control surfaces.
import * as THREE from 'three';

const NOISE = /* glsl */`
vec3 _m289(vec3 x){return x-floor(x*(1./289.))*289.;}
vec4 _m289(vec4 x){return x-floor(x*(1./289.))*289.;}
vec4 _perm(vec4 x){return _m289(((x*34.)+10.)*x);}
vec4 _tis(vec4 r){return 1.79284291400159-0.85373472095314*r;}
vec3 _fade(vec3 t){return t*t*t*(t*(t*6.-15.)+10.);}
float cnoise(vec3 P){
  vec3 Pi0=floor(P),Pi1=Pi0+vec3(1.);Pi0=_m289(Pi0);Pi1=_m289(Pi1);
  vec3 Pf0=fract(P),Pf1=Pf0-vec3(1.);
  vec4 ix=vec4(Pi0.x,Pi1.x,Pi0.x,Pi1.x),iy=vec4(Pi0.yy,Pi1.yy),iz0=Pi0.zzzz,iz1=Pi1.zzzz;
  vec4 ixy=_perm(_perm(ix)+iy),ixy0=_perm(ixy+iz0),ixy1=_perm(ixy+iz1);
  vec4 gx0=ixy0*(1./7.),gy0=fract(floor(gx0)*(1./7.))-.5;gx0=fract(gx0);
  vec4 gz0=vec4(.5)-abs(gx0)-abs(gy0),sz0=step(gz0,vec4(0.));gx0-=sz0*(step(0.,gx0)-.5);gy0-=sz0*(step(0.,gy0)-.5);
  vec4 gx1=ixy1*(1./7.),gy1=fract(floor(gx1)*(1./7.))-.5;gx1=fract(gx1);
  vec4 gz1=vec4(.5)-abs(gx1)-abs(gy1),sz1=step(gz1,vec4(0.));gx1-=sz1*(step(0.,gx1)-.5);gy1-=sz1*(step(0.,gy1)-.5);
  vec3 g000=vec3(gx0.x,gy0.x,gz0.x),g100=vec3(gx0.y,gy0.y,gz0.y),g010=vec3(gx0.z,gy0.z,gz0.z),g110=vec3(gx0.w,gy0.w,gz0.w);
  vec3 g001=vec3(gx1.x,gy1.x,gz1.x),g101=vec3(gx1.y,gy1.y,gz1.y),g011=vec3(gx1.z,gy1.z,gz1.z),g111=vec3(gx1.w,gy1.w,gz1.w);
  vec4 n0=_tis(vec4(dot(g000,g000),dot(g010,g010),dot(g100,g100),dot(g110,g110)));
  g000*=n0.x;g010*=n0.y;g100*=n0.z;g110*=n0.w;
  vec4 n1=_tis(vec4(dot(g001,g001),dot(g011,g011),dot(g101,g101),dot(g111,g111)));
  g001*=n1.x;g011*=n1.y;g101*=n1.z;g111*=n1.w;
  float n000=dot(g000,Pf0),n100=dot(g100,vec3(Pf1.x,Pf0.yz)),n010=dot(g010,vec3(Pf0.x,Pf1.y,Pf0.z)),n110=dot(g110,vec3(Pf1.xy,Pf0.z));
  float n001=dot(g001,vec3(Pf0.xy,Pf1.z)),n101=dot(g101,vec3(Pf1.x,Pf0.y,Pf1.z)),n011=dot(g011,vec3(Pf0.x,Pf1.yz)),n111=dot(g111,Pf1);
  vec3 f=_fade(Pf0);
  vec4 nz=mix(vec4(n000,n100,n010,n110),vec4(n001,n101,n011,n111),f.z);
  vec2 nyz=mix(nz.xy,nz.zw,f.y);
  return 2.2*mix(nyz.x,nyz.y,f.x);
}
// Blender-like Noise Texture (Detail 2, Roughness 0.45): centred on 0.5
float bnoise(vec3 p){ float a=1.,s=0.,n=0.; for(int i=0;i<3;i++){ s+=a*cnoise(p); n+=a; p*=2.; a*=.45; } return .5+.5*s/n*.75; }
vec3 _h3(vec3 c){ c=vec3(dot(c,vec3(127.1,311.7,74.7)),dot(c,vec3(269.5,183.3,246.1)),dot(c,vec3(113.5,271.9,124.6))); return fract(sin(c)*43758.5453); }
float voroCheb(vec3 p){ vec3 c=floor(p); float best=1e9, r=0.;
  for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)for(int k=-1;k<=1;k++){ vec3 g=c+vec3(i,j,k); vec3 h=_h3(g); vec3 d=g+h-p;
    float dd=max(max(abs(d.x),abs(d.y)),abs(d.z)); if(dd<best){best=dd; r=fract(h.x*7.13+h.y*3.7);} }
  return r; }
float seam(float coord,float period,float width){ float fr=fract(coord/period); float d=min(fr,1.-fr)*period; return 1.-smoothstep(width*.25,width,d); }
`;

export function applyPaint(material, scheme, jet) {
  const U = {
    uRootInv: { value: jet.rootInv },
    uBase: { value: new THREE.Color(scheme.base) },
    uUnder: { value: new THREE.Color(scheme.under || scheme.base) },
    uUnderOn: { value: scheme.under ? 1 : 0 },
    uTop: { value: new THREE.Color(scheme.top || scheme.base) },
    uTopXW: { value: scheme.top_xw || 0 },
    uSplCol: { value: new THREE.Color(scheme.splinter ? scheme.splinter[0] : '#000') },
    uSpl: { value: new THREE.Vector2(scheme.splinter ? scheme.splinter[1] : 0, scheme.splinter ? scheme.splinter[2] : 0) },
    uPanel: { value: new THREE.Vector4(...(scheme.panel ? scheme.panel.slice(0, 4) : [1, 1, 1, 0])) },
    uPanelDepth: { value: scheme.panel ? scheme.panel[4] : 0 },
  };
  const P = (scheme.patches || []).slice(0, 2);
  P.forEach((pt, i) => {
    U['uPC' + i] = { value: new THREE.Color(pt[0]) };
    U['uPP' + i] = { value: new THREE.Vector4(pt[1], pt[2], pt[3], pt[4]) };
  });
  material.userData.paintUniforms = U;
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uRootInv; varying vec3 vAirPos; varying vec3 vAirNrm;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        { vec4 wp = modelMatrix * vec4(transformed, 1.0); vec3 ap = (uRootInv * wp).xyz; vAirPos = vec3(ap.x, -ap.z, ap.y);
          vec3 wn = normalize(mat3(modelMatrix) * objectNormal); vec3 an = normalize(mat3(uRootInv) * wn); vAirNrm = vec3(an.x, -an.z, an.y); }`);
    let pdecl = '', pcode = '';
    P.forEach((_, i) => {
      pdecl += `uniform vec3 uPC${i}; uniform vec4 uPP${i};\n`;
      pcode += `{ float n = bnoise(p * uPP${i}.x + vec3(uPP${i}.w * 17.3)); c = mix(c, uPC${i}, smoothstep(uPP${i}.y, uPP${i}.z, n)); }\n`;
    });
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vAirPos; varying vec3 vAirNrm;
        uniform vec3 uBase, uUnder, uTop, uSplCol; uniform float uUnderOn, uTopXW, uPanelDepth; uniform vec2 uSpl; uniform vec4 uPanel;
        ${pdecl}
        ${NOISE}`)
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', `
        vec3 p = vAirPos; vec3 nn = normalize(vAirNrm); float nz = nn.z;
        vec3 c = uBase;
        ${pcode}
        if (uSpl.x > 0.) { float r = voroCheb(p * uSpl.x); c = mix(c, uSplCol, smoothstep(1. - uSpl.y, 1. - uSpl.y + .01, r)); }
        if (uTopXW > 0.) { float ax = abs(p.x) + (bnoise(p * .45) - .5) * 1.4;
          float band = 1. - smoothstep(uTopXW, uTopXW + .25, ax); c = mix(c, uTop, band * smoothstep(.15, .4, nz)); }
        if (uUnderOn > .5) c = mix(c, uUnder, 1. - smoothstep(-.5, -.2, nz));
        if (uPanelDepth > 0.) {
          float row = floor(p.y / uPanel.x);
          float ly = seam(p.y + .31, uPanel.x, uPanel.w);
          float lx = seam(abs(p.x) + row * .37, uPanel.y, uPanel.w);
          float lz = seam(p.z + row * .23, uPanel.z, uPanel.w);
          float lines = max(ly, mix(lz, lx, abs(nz)));
          c *= 1. - lines * uPanelDepth;
        }
        vec4 diffuseColor = vec4(c, opacity);`);
  };
  material.customProgramCacheKey = () => 'paint-' + JSON.stringify(scheme);
  material.needsUpdate = true;
}
