/**
 * lens-graphics/coat.js: a fur / hide coat on any material, for models whose colours are flat (the pack animals): fine hair grain in the normal, a soft
 * mottle and a darker topline in the colour, a rougher surface with a sheen at grazing angles. Pattern lives in the model's own space, so it moves with the
 * animal and never swims.
 *
 *   import { furCoat, paletteCoat } from 'lens-graphics/coat.js';
 *   model.traverse((m) => { if (m.isMesh) m.material = furCoat(m.material, { length: 'short', scale: model.scale.x }); });
 *
 * Options: length ('short' horse, cow, deer: a grain | 'long' wolf, dog, fox: strands along the body), scale (the model's world scale, so the grain is in
 * metres), strength (0..1: 1), up (the model's up axis in its own space: [0, 1, 0]). Eyes, noses, hooves and horns (by material name) are left alone.
 * patches ({ color, size (m: 0.45), share (0..1 of the coat: 0.45) }): pinto / holstein / piebald patches in the model's space, soft edged.
 * Returns a clone; the original material is not changed.
 *
 * paletteCoat({ palette: [{ name, color, roughness }], length, scale, strength, patches }): ONE material for a whole animal whose parts were merged into
 * one geometry (one draw): the geometry carries a float attribute 'aCoatPal' (the palette entry of each vertex); each entry is coloured, given its
 * roughness and treated as bare / coat / hair by its name, as furCoat treats a material. Patches land on entries named Main*.
 */
import * as THREE from 'three';

const HAIR = /hair|mane|tail/i;
const BARE = /eye|nose|hoof|hooves|horn|antler|teeth|tooth|claw|nail/i;
const PATCHED = /^Main/;
const NOISE = `
float coatHash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float coatNoise( vec3 x ) { vec3 i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( mix( coatHash( i ), coatHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( coatHash( i + vec3( 0, 1, 0 ) ), coatHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
	            mix( mix( coatHash( i + vec3( 0, 0, 1 ) ), coatHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( coatHash( i + vec3( 0, 1, 1 ) ), coatHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }
float coatFbm( vec3 p ) { float a = 0.5, s = 0.0; for ( int i = 0; i < 4; i++ ) { s += a * coatNoise( p ); p *= 2.03; a *= 0.5; } return s; }
`;
const KIND = (name) => (BARE.test(name || '') ? 0 : HAIR.test(name || '') ? 2 : 1);   // bare | coat | hair (strands on any animal)
const ROUGH = (kind, long) => (kind === 2 ? 0.6 : long ? 0.92 : 0.62);   // a short coat is sleek (satin), long fur matte, a mane glossy

/** One material for a merged animal (see the header). */
export function paletteCoat(opts = {}) {
  const long = opts.length === 'long', m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 }); m.name = 'coat-palette';
  const entries = (opts.palette || []).map((e) => { const k = KIND(e.name);
    return { color: new THREE.Color(e.color ?? '#fff'), rough: k === 0 ? (e.roughness ?? 0.5) : ROUGH(k, long), kind: k, patch: !!opts.patches && k === 1 && PATCHED.test(e.name || '') }; });
  return build(m, entries, opts, long, true);
}

export function furCoat(material, opts = {}) {
  if (!material || BARE.test(material.name || '')) return material;
  const kind = KIND(material.name), m = material.clone(), long = kind === 2 || opts.length === 'long';
  m.roughness = ROUGH(kind, long); m.metalness = 0;   // hair is never metal
  return build(m, [{ color: new THREE.Color(1, 1, 1), rough: 1, kind, patch: !!opts.patches && kind === 1 }], opts, long, false, material);
}

function build(m, entries, opts, long, palette, src = null) {
  const k = opts.strength ?? 1, pt = entries.some((e) => e.patch) ? opts.patches : null, N = Math.max(1, entries.length);
  const U = { uCoatScale: { value: opts.scale ?? 1 }, uCoatK: { value: k }, uCoatUp: { value: new THREE.Vector3(...(opts.up || [0, 1, 0])).normalize() },
    uCoatPatch: { value: new THREE.Color(pt ? pt.color : '#fff') }, uCoatPatchF: { value: 1 / (pt?.size ?? 0.45) }, uCoatPatchT: { value: 0.62 - 0.3 * (pt?.share ?? 0.45) },
    uCoatPalC: { value: entries.map((e) => e.color) }, uCoatPalR: { value: entries.map((e) => new THREE.Vector3(e.rough, e.kind, e.patch ? 1 : 0)) } };
  const prev = src && src.onBeforeCompile, prevKey = src && src.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => {
    if (typeof prev === 'function' && prev !== THREE.Material.prototype.onBeforeCompile) prev.call(src, sh, r);
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vCoatP;\nuniform float uCoatScale;\n${palette ? 'attribute float aCoatPal;\nvarying float vCoatPal;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvCoatP = position * uCoatScale;${palette ? ' vCoatPal = aCoatPal;' : ''}`);   // rest-pose position: the coat rides the skin
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vCoatP;\n${palette ? 'varying float vCoatPal;' : ''}
uniform float uCoatK;\nuniform vec3 uCoatUp;\nuniform vec3 uCoatPatch;\nuniform float uCoatPatchF, uCoatPatchT;\nuniform vec3 uCoatPalC[ ${N} ];\nuniform vec3 uCoatPalR[ ${N} ];\n${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
#ifdef FLAT_SHADED
	vec3 coatN = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );   // a mesh with no normals: three declares no vNormal
#else
	vec3 coatN = normalize( vNormal );
#endif
	int coatI = ${palette ? `clamp( int( vCoatPal + 0.5 ), 0, ${N - 1} )` : '0'}; vec3 coatE = uCoatPalR[ coatI ]; float coatKind = coatE.y, coatOn = coatKind > 0.5 ? 1.0 : 0.0;
	diffuseColor.rgb *= uCoatPalC[ coatI ];
	{ float mott = coatFbm( vCoatP * 2.2 ) - 0.5, fine = coatFbm( vCoatP * 38.0 ) - 0.5, top = dot( coatN, vec3( 0.0, 1.0, 0.0 ) );
	  ${pt ? 'if ( coatE.z > 0.5 ) { float pn = coatFbm( vCoatP * uCoatPatchF + vec3( 7.1, 3.3, 1.7 ) ) + 0.04 * fine; diffuseColor.rgb = mix( diffuseColor.rgb, uCoatPatch, smoothstep( uCoatPatchT - 0.015, uCoatPatchT + 0.015, pn ) ); }' : ''}
	  diffuseColor.rgb *= 1.0 + coatOn * uCoatK * ( 0.16 * mott + 0.08 * fine - 0.07 * smoothstep( 0.4, 0.95, top ) ); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n\troughnessFactor *= uCoatPalR[ coatI ].x;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
	if ( coatOn > 0.5 ) { // hair grain as a bump: strands on manes and tails, ${long ? 'strands stretched along the body (long fur)' : 'a fine short grain'} on the coat
	  bool hairy = coatKind > 1.5;
	  vec3 q = vCoatP * ( hairy ? vec3( 160.0, 6.0, 160.0 ) : ${long ? 'vec3( 55.0, 18.0, 55.0 )' : 'vec3( 420.0, 260.0, 420.0 )'} );
	  float h = ( coatNoise( q ) + 0.5 * coatNoise( q * 2.1 ) ) * uCoatK * ( hairy ? 0.012 : ${long ? '0.010' : '0.0009'} );
	  vec3 dpx = dFdx( - vViewPosition ), dpy = dFdy( - vViewPosition ); float hx = dFdx( h ), hy = dFdy( h );
	  vec3 r1 = cross( dpy, normal ), r2 = cross( normal, dpx ); float det = dot( dpx, r1 );
	  vec3 g = sign( det ) * ( hx * r1 + hy * r2 ); normal = normalize( abs( det ) * normal - g ); }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
	{ // a soft sheen where the hair turns away (the rim of a coat in light)
	  float rim = pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 3.0 ); reflectedLight.indirectDiffuse += diffuseColor.rgb * rim * 0.35 * uCoatK * coatOn; }`);
  };
  const kinds = palette ? 'pal' + N : entries[0].kind === 2 ? 'hair' : 'coat';
  m.customProgramCacheKey = () => `${prevKey ? prevKey.call(src) : ''}|lens-coat-${kinds}-${long ? 'long' : 'short'}${pt ? '-patches' : ''}`;
  m.userData.coat = U;
  return m;
}
