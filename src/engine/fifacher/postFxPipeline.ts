import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { clamp, GraphicsQualityTier } from './fifacherUtils';

const CopyShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() { gl_FragColor = texture2D( tDiffuse, vUv ); }
  `,
};

const MobileGradeShader = {
  name: 'MobileBroadcastGradeShader',
  uniforms: {
    tDiffuse: { value: null },
    uExposure: { value: 1.06 },
    uContrast: { value: 1.12 },
    uSaturation: { value: 1.16 },
    uVignette: { value: 0.14 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uExposure;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVignette;
    varying vec2 vUv;

    float luma( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }

    void main() {
      vec4 texel = texture2D( tDiffuse, vUv );
      vec3 raw = texel.rgb;
      if ( !( raw.r >= 0.0 && raw.g >= 0.0 && raw.b >= 0.0 ) ) {
        raw = vec3( 0.0 );
      }
      vec3 col = clamp( raw, vec3( 0.0 ), vec3( 100.0 ) ) * uExposure;
      col = pow( max( col, vec3( 1e-4 ) ) * ( 1.0 / 0.16 ), vec3( uContrast ) ) * 0.16;
      float l = luma( col );
      col = max( mix( vec3( l ), col, uSaturation ), vec3( 0.0 ) );
      float d = length( vUv - 0.5 ) * 1.41421356;
      col *= 1.0 - uVignette * smoothstep( 0.50, 1.0, d );
      gl_FragColor = vec4( clamp( col, vec3( 0.0 ), vec3( 10.0 ) ), 1.0 );
    }
  `,
};

class SceneDepthPass extends RenderPass {
  private target: THREE.WebGLRenderTarget;
  private _copyMat: THREE.ShaderMaterial;
  private _quad: FullScreenQuad;

  constructor(scene: THREE.Scene, camera: THREE.Camera, target: THREE.WebGLRenderTarget) {
    super(scene, camera);
    this.needsSwap = false;
    this.target = target;
    this._copyMat = new THREE.ShaderMaterial({
      name: 'PostFX.blit',
      uniforms: THREE.UniformsUtils.clone(CopyShader.uniforms),
      vertexShader: CopyShader.vertexShader,
      fragmentShader: CopyShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });
    this._quad = new FullScreenQuad(this._copyMat);
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
    deltaTime: number,
    maskActive: boolean
  ) {
    const toScreen = this.renderToScreen;
    this.renderToScreen = false;
    super.render(renderer, writeBuffer, this.target, deltaTime, maskActive);
    this.renderToScreen = toScreen;
    this._copyMat.uniforms.tDiffuse.value = this.target.texture;
    renderer.setRenderTarget(toScreen ? null : readBuffer);
    this._quad.render(renderer);
  }

  override setSize(width: number, height: number) {
    this.target.setSize(width, height);
  }

  override dispose() {
    this._quad.dispose();
    this._copyMat.dispose();
  }
}

function makeLensShader(taps: number, isUltra: boolean) {
  return {
    name: 'BroadcastLensShader',
    defines: { DOF_TAPS: taps },
    uniforms: {
      tDiffuse: { value: null },
      tDepth: { value: null },
      uTexel: { value: new THREE.Vector2(1 / 1920, 1 / 1080) },
      uPixelScale: { value: 1.0 },
      uNear: { value: 0.4 },
      uFar: { value: 650.0 },
      uTanHalf: { value: new THREE.Vector2(0.4, 0.3) },
      uCamY: { value: 11.0 },
      uCamRowY: { value: new THREE.Vector3(0, 1, 0) },
      uDof: { value: isUltra ? 0.44 : 0.38 },
      uFocusFallback: { value: 38.0 },
      uFarRange: { value: 1.55 },
      uNearRange: { value: 3.60 },
      uFarMax: { value: 0.52 },
      uNearMax: { value: 0.24 },
      uMaxRadius: { value: isUltra ? 1.48 : 1.35 },
      uHaze: { value: 0.32 },
      uHazeStart: { value: 38.0 },
      uHazeDensity: { value: 0.0032 },
      uHazeY: { value: new THREE.Vector2(8.0, 32.0) },
      uHazeColor: { value: new THREE.Vector3(0.062, 0.070, 0.086) },
      uExposure: { value: 1.09 },
      uPivot: { value: 0.16 },
      uContrast: { value: isUltra ? 1.16 : 1.14 },
      uToe: { value: 0.27 },
      uToeRange: { value: 0.12 },
      uHiGain: { value: isUltra ? 0.16 : 0.14 },
      uHiKnee: { value: new THREE.Vector2(0.42, 1.12) },
      uSaturation: { value: isUltra ? 1.18 : 1.16 },
      uShadowTint: { value: new THREE.Vector3(0.925, 0.965, 1.045) },
      uVignette: { value: isUltra ? 0.17 : 0.16 },
      uGrain: { value: isUltra ? 0.0024 : 0.0026 },
      uGrainSeed: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform sampler2D tDepth;
      uniform vec2 uTexel;
      uniform float uPixelScale;
      uniform float uNear;
      uniform float uFar;
      uniform vec2 uTanHalf;
      uniform float uCamY;
      uniform vec3 uCamRowY;
      uniform float uDof;
      uniform float uFocusFallback;
      uniform float uFarRange;
      uniform float uNearRange;
      uniform float uFarMax;
      uniform float uNearMax;
      uniform float uMaxRadius;
      uniform float uHaze;
      uniform float uHazeStart;
      uniform float uHazeDensity;
      uniform vec2 uHazeY;
      uniform vec3 uHazeColor;
      uniform float uExposure;
      uniform float uPivot;
      uniform float uContrast;
      uniform float uToe;
      uniform float uToeRange;
      uniform float uHiGain;
      uniform vec2 uHiKnee;
      uniform float uSaturation;
      uniform vec3 uShadowTint;
      uniform float uVignette;
      uniform float uGrain;
      uniform float uGrainSeed;
      varying vec2 vUv;

      float luma( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
      float hash12( vec2 p ) {
        vec3 p3 = fract( vec3( p.xyx ) * 0.1031 );
        p3 += dot( p3, p3.yzx + 33.33 );
        return fract( ( p3.x + p3.y ) * p3.z );
      }
      float viewDist( vec2 uv ) {
        float d = texture2D( tDepth, uv ).x;
        float ndc = d * 2.0 - 1.0;
        return ( 2.0 * uNear * uFar ) / ( uFar + uNear - ndc * ( uFar - uNear ) );
      }
      float coc( float z, float focus ) {
        float k = 0.0;
        if ( z > focus ) {
          float t = clamp( ( z - focus ) / ( max( z, 0.001 ) * uFarRange ), 0.0, 1.0 );
          k = t * t * uFarMax;
        } else {
          float t = clamp( ( focus - z ) / ( max( focus, 0.001 ) * uNearRange ), 0.0, 1.0 );
          k = t * t * uNearMax;
        }
        return k * uMaxRadius * uPixelScale * uDof;
      }

      void main() {
        float skyZ = uFar * 0.55;
        const float BIG = 1.0e6;
        vec2 c0 = vec2( 0.5, 0.5 );
        float a0 = viewDist( c0 + vec2( -0.035, 0.0 ) );
        float a1 = viewDist( c0 + vec2(  0.035, 0.0 ) );
        float a2 = viewDist( c0 );
        float a3 = viewDist( c0 + vec2( 0.0, -0.045 ) );
        float a4 = viewDist( c0 + vec2( 0.0,  0.045 ) );
        a0 = a0 < skyZ ? a0 : BIG; a1 = a1 < skyZ ? a1 : BIG;
        a2 = a2 < skyZ ? a2 : BIG; a3 = a3 < skyZ ? a3 : BIG;
        a4 = a4 < skyZ ? a4 : BIG;
        float lo, hi;
        lo = min( a0, a1 ); hi = max( a0, a1 ); a0 = lo; a1 = hi;
        lo = min( a3, a4 ); hi = max( a3, a4 ); a3 = lo; a4 = hi;
        lo = min( a0, a3 ); hi = max( a0, a3 ); a0 = lo; a3 = hi;
        lo = min( a1, a4 ); hi = max( a1, a4 ); a1 = lo; a4 = hi;
        lo = min( a1, a2 ); hi = max( a1, a2 ); a1 = lo; a2 = hi;
        lo = min( a2, a3 ); hi = max( a2, a3 ); a2 = lo; a3 = hi;
        lo = min( a1, a2 ); hi = max( a1, a2 ); a1 = lo; a2 = hi;

        float focus = ( a2 > BIG * 0.5 ) ? uFocusFallback : clamp( a2, 3.0, 120.0 );
        float zC = viewDist( vUv );
        float rC = coc( zC, focus );
        vec4 texel = texture2D( tDiffuse, vUv );
        vec3 col = clamp( texel.rgb, vec3( 0.0 ), vec3( 100.0 ) );
        if ( !( col.r >= 0.0 && col.g >= 0.0 && col.b >= 0.0 ) ) {
          col = vec3( 0.0 );
        }

        if ( rC > 0.65 ) {
          float ang = hash12( gl_FragCoord.xy ) * 6.2831853;
          vec2 rot = vec2( cos( ang ), sin( ang ) );
          vec3 sum = col;
          float wsum = 1.0;
          for ( int i = 0; i < DOF_TAPS; i++ ) {
            float a = float( i ) * 2.3999632;
            vec2 dir = vec2( cos( a ), sin( a ) );
            dir = vec2( dir.x * rot.x - dir.y * rot.y, dir.x * rot.y + dir.y * rot.x );
            float rr = sqrt( ( float( i ) + 0.5 ) / float( DOF_TAPS ) );
            vec2 offPx = dir * rr * rC;
            vec2 uv = clamp( vUv + offPx * uTexel, vec2( 0.0 ), vec2( 1.0 ) );
            float rT = coc( viewDist( uv ), focus );
            float w = clamp( rT - length( offPx ) + 1.0, 0.0, 1.0 );
            vec3 tap = clamp( texture2D( tDiffuse, uv ).rgb, vec3( 0.0 ), vec3( 100.0 ) );
            if ( tap.r >= 0.0 && tap.g >= 0.0 && tap.b >= 0.0 ) {
              sum += tap * w;
              wsum += w;
            }
          }
          col = sum / wsum;
        }

        vec2 ndc = vUv * 2.0 - 1.0;
        vec3 viewP = vec3( ndc.x * uTanHalf.x * zC, ndc.y * uTanHalf.y * zC, -zC );
        float worldY = uCamY + dot( uCamRowY, viewP );
        float hz = 1.0 - exp( -uHazeDensity * max( zC - uHazeStart, 0.0 ) );
        hz *= smoothstep( uHazeY.x, uHazeY.y, worldY );
        hz *= 1.0 - smoothstep( 240.0, 400.0, zC );
        col = mix( col, uHazeColor, clamp( hz * uHaze, 0.0, 1.0 ) );

        col *= uExposure;
        col = pow( max( col, vec3( 1e-4 ) ) * ( 1.0 / uPivot ), vec3( uContrast ) ) * uPivot;
        float l = luma( col );
        col *= mix( 1.0 - uToe, 1.0, smoothstep( 0.0, uToeRange, l ) );
        l = luma( col );
        col *= 1.0 + uHiGain * smoothstep( uHiKnee.x, uHiKnee.y, l );
        l = luma( col );
        float shadowMask = 1.0 - smoothstep( 0.0, 0.30, l );
        col *= mix( vec3( 1.0 ), uShadowTint, shadowMask );
        l = luma( col );
        col = max( mix( vec3( l ), col, uSaturation ), vec3( 0.0 ) );

        vec2 q = vUv - 0.5;
        float d = length( q ) * 1.41421356;
        col *= 1.0 - uVignette * smoothstep( 0.46, 1.0, d );

        l = luma( col );
        float gw = smoothstep( 0.030, 0.095, l ) * ( 0.25 + 0.75 * min( l * 3.0, 1.0 ) );
        float n = hash12( gl_FragCoord.xy + vec2( uGrainSeed * 31.7, uGrainSeed * 17.3 ) );
        col += ( n - 0.5 ) * uGrain * gw;
        gl_FragColor = vec4( clamp( col, vec3( 0.0 ), vec3( 10.0 ) ), 1.0 );
      }
    `,
  };
}

export interface PostFxController {
  render(dt: number): void;
  resize(w: number, h: number): void;
  setDynamicPerfBias(lowPerf: boolean): void;
  forceDirectFallback?(): void;
  dispose(): void;
}

export function createFifacherPostFX(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  qualityTier: GraphicsQualityTier
): PostFxController {
  // Software WebGL or non-WebGL2 devices render directly for guaranteed visibility and smooth FPS
  const isWebGL2 = renderer.capabilities.isWebGL2;
  const supportsHalfFloat =
    isWebGL2 &&
    (renderer.extensions.has('EXT_color_buffer_float') ||
      renderer.extensions.has('EXT_color_buffer_half_float'));

  if (qualityTier === 'software' || !isWebGL2 || !supportsHalfFloat) {
    return {
      render() {
        renderer.render(scene, camera);
      },
      resize() {},
      setDynamicPerfBias() {},
      dispose() {},
    };
  }

  const size = renderer.getSize(new THREE.Vector2());
  const pixelRatio = renderer.getPixelRatio();
  const pw = Math.max(1, Math.floor(size.x * pixelRatio));
  const ph = Math.max(1, Math.floor(size.y * pixelRatio));

  // Lightweight 60fps mobile path: no depth copy, no multi-mip bloom — crisp broadcast grade + OutputPass
  if (qualityTier === 'mobile60') {
    const mobileTarget = new THREE.WebGLRenderTarget(pw, ph, {
      type: THREE.HalfFloatType,
      samples: 0,
      stencilBuffer: false,
    });
    const composer = new EffectComposer(renderer, mobileTarget);
    const renderPass = new RenderPass(scene, camera);
    composer.addPass(renderPass);
    const gradePass = new ShaderPass(MobileGradeShader);
    composer.addPass(gradePass);
    composer.addPass(new OutputPass());
    composer.setSize(size.x, size.y);

    let healthy = true;
    let perfBias = false;
    let verified = false;
    let frameCount = 0;

    const resize = (w: number, h: number) => {
      if (!healthy || perfBias) return;
      verified = false;
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(w, h);
    };
    resize(size.x, size.y);

    return {
      render() {
        const gl = renderer.getContext();
        if (gl.isContextLost?.()) return;
        if (!healthy || perfBias) {
          renderer.setRenderTarget(null);
          renderer.render(scene, camera);
          return;
        }
        try {
          composer.render();
          frameCount++;
          if (!verified || frameCount % 60 === 0) {
            verified = true;
            if (gl.getError() !== gl.NO_ERROR) {
              healthy = false;
              renderer.setRenderTarget(null);
              renderer.render(scene, camera);
            }
          }
        } catch {
          healthy = false;
          renderer.setRenderTarget(null);
          renderer.render(scene, camera);
        }
      },
      resize,
      setDynamicPerfBias(lowPerf: boolean) {
        perfBias = lowPerf;
      },
      forceDirectFallback() {
        healthy = false;
      },
      dispose() {
        mobileTarget.dispose();
        renderPass.dispose();
        composer.dispose();
      },
    };
  }

  const isUltra = qualityTier === 'ultra';

  // Do NOT attach a single-sample DepthTexture to a multisampled FBO on WebGL2,
  // because some drivers (Safari/Metal/mobile ANGLE) flag FRAMEBUFFER_INCOMPLETE_MULTISAMPLE
  // and render pure black. Use samples: 0 here for 100% cross-GPU compatibility.
  const sceneTarget = new THREE.WebGLRenderTarget(pw, ph, {
    type: THREE.HalfFloatType,
    samples: 0,
    stencilBuffer: false,
  });
  sceneTarget.depthTexture = new THREE.DepthTexture(pw, ph, THREE.UnsignedIntType);

  const ldrTarget = new THREE.WebGLRenderTarget(pw, ph, {
    type: THREE.HalfFloatType,
    stencilBuffer: false,
  });

  const composer = new EffectComposer(renderer, ldrTarget);
  const renderPass = new SceneDepthPass(scene, camera, sceneTarget);
  composer.addPass(renderPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(pw, ph),
    isUltra ? 0.16 : 0.14,
    0.36,
    0.96
  );
  const highPassUniforms = bloomPass.highPassUniforms as Record<string, { value: number }> | undefined;
  if (highPassUniforms?.smoothWidth) {
    highPassUniforms.smoothWidth.value = 0.12;
  }
  composer.addPass(bloomPass);

  const lensShader = makeLensShader(isUltra ? 8 : 6, isUltra);
  const gradePass = new ShaderPass(lensShader);
  const gu = gradePass.uniforms;
  gu.tDepth.value = sceneTarget.depthTexture;
  composer.addPass(gradePass);

  composer.addPass(new OutputPass());
  composer.setSize(size.x, size.y);

  let timeAcc = 0;
  let avgDt = 1 / 60;
  let postFxHealthy = true;
  let perfBias = false;
  let verifiedFirstFrame = false;
  let frameCount = 0;
  const baseDof = isUltra ? 0.44 : 0.38;

  const syncCamera = () => {
    const e = camera.projectionMatrix.elements;
    const rawTx = e[0] !== 0 ? 1 / Math.abs(e[0]) : 0.5;
    const rawTy = e[5] !== 0 ? 1 / Math.abs(e[5]) : 0.35;
    const tx = Number.isFinite(rawTx) ? rawTx : 0.5;
    const ty = Number.isFinite(rawTy) ? rawTy : 0.35;
    gu.uTanHalf.value.set(tx, ty);
    gu.uNear.value = Number.isFinite(camera.near) ? camera.near : 0.4;
    gu.uFar.value = Number.isFinite(camera.far) ? camera.far : 650;
    const m = camera.matrixWorld.elements;
    const r0 = Number.isFinite(m[1]) ? m[1] : 0;
    const r1 = Number.isFinite(m[5]) ? m[5] : 1;
    const r2 = Number.isFinite(m[9]) ? m[9] : 0;
    const cy = Number.isFinite(m[13]) ? m[13] : 11;
    gu.uCamRowY.value.set(r0, r1, r2);
    gu.uCamY.value = cy;
    const dy = r2 * -1;
    let fb = 38;
    if (dy < -0.02) fb = clamp((1.0 - cy) / dy, 8, 120);
    gu.uFocusFallback.value = Number.isFinite(fb) ? fb : 38;
  };

  const resize = (w: number, h: number) => {
    if (!postFxHealthy) return;
    verifiedFirstFrame = false;
    const pr = renderer.getPixelRatio();
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    const dw = Math.max(1, Math.floor(w * pr));
    const dh = Math.max(1, Math.floor(h * pr));
    gu.uTexel.value.set(1 / dw, 1 / dh);
    gu.uPixelScale.value = dh / 1080;
    syncCamera();
  };
  resize(size.x, size.y);

  return {
    render(dt: number) {
      const gl = renderer.getContext();
      if (gl.isContextLost?.()) return;
      if (!postFxHealthy) {
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        return;
      }
      timeAcc += dt;
      if (dt > 0 && dt < 0.2) {
        avgDt = avgDt * 0.92 + dt * 0.08;
      }
      // Ease off DOF blur and bloom if GPU exceeds frame budget so player motion stays silky smooth
      const easeOff = perfBias || avgDt > 0.022;
      gu.uDof.value = easeOff ? 0.0 : baseDof;
      bloomPass.enabled = !perfBias && avgDt <= 0.026;
      gu.uGrainSeed.value = Math.floor(timeAcc * 60) % 64;
      syncCamera();
      try {
        composer.render();
        frameCount++;
        if (!verifiedFirstFrame || frameCount % 60 === 0) {
          verifiedFirstFrame = true;
          const err = gl.getError();
          if (err !== gl.NO_ERROR) {
            postFxHealthy = false;
            renderer.setRenderTarget(null);
            renderer.render(scene, camera);
          }
        }
      } catch {
        postFxHealthy = false;
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
      }
    },
    resize,
    setDynamicPerfBias(lowPerf: boolean) {
      perfBias = lowPerf;
    },
    forceDirectFallback() {
      postFxHealthy = false;
    },
    dispose() {
      sceneTarget.depthTexture?.dispose();
      sceneTarget.dispose();
      ldrTarget.dispose();
      renderPass.dispose();
      bloomPass.dispose();
      composer.dispose();
    },
  };
}
