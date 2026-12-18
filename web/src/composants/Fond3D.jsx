// Fond 3D FIXE derrière la page (chargé à part, après le journal) : une vue « depuis l'espace ».
//  - la Terre (textures NASA) : face jour, face nuit avec les lumières des villes, reflets du
//    soleil sur les océans, relief, nuages et halo d'atmosphère ;
//  - des arcs d'attaque entre grandes villes : plus il y a de failles KEV, plus il y en a,
//    et plus ils sont orange ;
//  - un satellite réaliste en orbite par faille « à patcher » non lue de la semaine ;
//  - un champ d'étoiles et la Lune au loin.
// La qualité s'adapte à la machine (Moniteur) ; vrai bloom sur ordinateur uniquement.
import * as THREE from 'three';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber';
import { EffectComposer, Bloom } from '@react-three/postprocessing';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const PALETTES = {
  sombre: { calme: '#c6ff3d', alerte: '#ff5a1f', melange: THREE.AdditiveBlending, etoiles: true, atmosphere: 1 },
  clair: { calme: '#3d6a00', alerte: '#c2360a', melange: THREE.NormalBlending, etoiles: false, atmosphere: 0.55 },
};
// Direction du soleil (repère de la scène) : il éclaire depuis la droite, la face gauche est
// dans la nuit et laisse voir les villes illuminées.
const SOLEIL = new THREE.Vector3(1, 0.35, 0.55).normalize();
const INCLINAISON_TERRE = 23.44 * (Math.PI / 180);

// Grandes villes (latitude, longitude) : départs et arrivées des arcs.
const VILLES = [
  [48.86, 2.35], [51.51, -0.13], [52.52, 13.4], [40.42, -3.7], [41.9, 12.5], [59.33, 18.07],
  [55.76, 37.62], [50.45, 30.52], [40.71, -74.0], [37.77, -122.42], [41.88, -87.63], [43.65, -79.38],
  [19.43, -99.13], [-23.55, -46.63], [-34.6, -58.38], [4.71, -74.07], [6.52, 3.38], [30.04, 31.24],
  [-26.2, 28.05], [25.2, 55.27], [28.61, 77.21], [19.08, 72.88], [1.35, 103.82], [39.9, 116.4],
  [31.23, 121.47], [37.57, 126.98], [35.68, 139.69], [-33.87, 151.21], [22.32, 114.17], [13.75, 100.5],
];

// ---------------------------------------------------------------- état partagé hors React
const entree = { px: 0, py: 0, defile: 0, hauteurEntete: 600, t: 0, vitesse: 1, parallaxe: 1 };
const MODES = { plein: { vitesse: 1, parallaxe: 1 }, doux: { vitesse: 0.35, parallaxe: 0 }, fige: { vitesse: 0, parallaxe: 0 } };
function suivrePointeur(e) {
  entree.px = (e.clientX / innerWidth) * 2 - 1;
  entree.py = (e.clientY / innerHeight) * 2 - 1;
}
function suivreDefilement() { entree.defile = scrollY; }
function mesurerEntete() { entree.hauteurEntete = document.querySelector('.console')?.offsetHeight || innerHeight * 0.85; }

function aleatoire(graine) {
  return () => {
    graine |= 0; graine = (graine + 0x6d2b79f5) | 0;
    let t = Math.imul(graine ^ (graine >>> 15), 1 | graine);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Point de la sphère de rayon r pour une latitude/longitude (même convention que SphereGeometry). */
function surSphere(lat, lon, r = 1, cible = new THREE.Vector3()) {
  const phi = ((lon + 180) / 360) * Math.PI * 2;
  const theta = ((90 - lat) * Math.PI) / 180;
  return cible.set(-Math.cos(phi) * Math.sin(theta) * r, Math.cos(theta) * r, Math.sin(phi) * Math.sin(theta) * r);
}

// ---------------------------------------------------------------- hooks
function useMedia(requete) {
  const [ok, setOk] = useState(() => matchMedia(requete).matches);
  useEffect(() => {
    const mq = matchMedia(requete);
    const maj = () => setOk(mq.matches);
    mq.addEventListener('change', maj);
    return () => mq.removeEventListener('change', maj);
  }, [requete]);
  return ok;
}

function useOngletActif() {
  const [actif, setActif] = useState(!document.hidden);
  useEffect(() => {
    const maj = () => setActif(!document.hidden);
    document.addEventListener('visibilitychange', maj);
    return () => document.removeEventListener('visibilitychange', maj);
  }, []);
  return actif;
}

// ---------------------------------------------------------------- utilitaires de scène
/** Avance le « temps de la scène » : premier composant du Canvas, donc mis à jour en premier. */
function Temps() {
  useFrame((_, delta) => { entree.t += Math.min(delta, 0.1) * entree.vitesse; });
  return null;
}

/**
 * Qualité adaptative : deux mesures d'affilée sous 45 images/s → on baisse d'un cran.
 * On sacrifie d'abord le bloom, puis la sur-résolution ; jamais sous la résolution
 * réelle de l'écran (sinon l'image devient floue).
 */
function Moniteur({ qualite, onBaisse }) {
  const mesure = useRef({ images: 0, debut: 0, ignore: 2, mauvaises: 0 });
  useFrame((state) => {
    const m = mesure.current;
    const maintenant = state.clock.elapsedTime;
    if (!m.debut) m.debut = maintenant;
    m.images++;
    if (maintenant - m.debut < 1.5) return;
    const fps = m.images / (maintenant - m.debut);
    m.images = 0; m.debut = maintenant;
    if (m.ignore > 0) { m.ignore--; return; }
    m.mauvaises = fps < 45 ? m.mauvaises + 1 : 0;
    if (m.mauvaises >= 2 && qualite > 0) { m.mauvaises = 0; m.ignore = 1; onBaisse(); }
  });
  return null;
}

/** Reflets réalistes des métaux (satellites) : environnement « studio » calculé sur place, sans image externe. */
function Environnement() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    return () => { scene.environment = null; env.dispose(); pmrem.dispose(); };
  }, [gl, scene]);
  return null;
}

function Camera({ fige }) {
  useFrame((state, delta) => {
    if (fige) return;
    const c = state.camera;
    const t = entree.t;
    const k = entree.parallaxe;
    c.position.x = THREE.MathUtils.damp(c.position.x, entree.px * 0.3 * k + Math.sin(t * 0.07) * 0.2, 2.5, delta);
    c.position.y = THREE.MathUtils.damp(c.position.y, -entree.py * 0.18 * k + Math.cos(t * 0.05) * 0.12, 2.5, delta);
    c.lookAt(0, 0, 0);
  });
  return null;
}

// ---------------------------------------------------------------- étoiles
const etoilesVertex = /* glsl */ `
  attribute float taille;
  attribute vec3 teinte;
  varying vec3 vTeinte;
  varying float vScintille;
  uniform float uTemps;
  void main() {
    vTeinte = teinte;
    vScintille = 0.75 + 0.25 * sin(uTemps * (1.5 + taille) + position.x * 13.0);
    gl_PointSize = taille;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const etoilesFragment = /* glsl */ `
  varying vec3 vTeinte;
  varying float vScintille;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(vTeinte * vScintille, a * a);
  }`;

function Etoiles({ nombre }) {
  const ref = useRef();
  const mat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: etoilesVertex, fragmentShader: etoilesFragment, uniforms: { uTemps: { value: 0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }), []);
  useEffect(() => () => mat.dispose(), [mat]);
  const { positions, tailles, teintes } = useMemo(() => {
    const r = aleatoire(11);
    const p = new Float32Array(nombre * 3), t = new Float32Array(nombre), c = new Float32Array(nombre * 3);
    const couleurs = [new THREE.Color('#9bb0ff'), new THREE.Color('#cad7ff'), new THREE.Color('#fff4ea'), new THREE.Color('#ffd2a1'), new THREE.Color('#ffffff')];
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    for (let i = 0; i < nombre; i++) {
      surSphere(Math.asin(r() * 2 - 1) * (180 / Math.PI), r() * 360 - 180, 40).toArray(p, i * 3);
      // Beaucoup de petites étoiles, quelques brillantes (comme dans le vrai ciel)
      t[i] = (0.6 + Math.pow(r(), 6) * 3.2) * dpr;
      couleurs[Math.floor(r() * couleurs.length)].clone().multiplyScalar(0.55 + r() * 0.45).toArray(c, i * 3);
    }
    return { positions: p, tailles: t, teintes: c };
  }, [nombre]);
  useFrame((state, delta) => {
    const d = (entree.defile / innerHeight) * entree.parallaxe;
    ref.current.rotation.y -= delta * entree.vitesse * 0.004;
    ref.current.rotation.x = THREE.MathUtils.damp(ref.current.rotation.x, d * 0.05, 10, delta);
    mat.uniforms.uTemps.value = entree.t;
  });
  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-taille" args={[tailles, 1]} />
        <bufferAttribute attach="attributes-teinte" args={[teintes, 3]} />
      </bufferGeometry>
      <primitive object={mat} attach="material" />
    </points>
  );
}

// ---------------------------------------------------------------- la Terre
// Bruit 3D « fbm » (couches de bruit superposées) : ajoute aux nuages un détail calculé au
// pixel près, donc net quelle que soit la taille d'affichage (technique de « texture de détail »).
const bruitGlsl = /* glsl */ `
  float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float bruit3(vec3 x) {
    vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * bruit3(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return v; }
  // Point de la sphère correspondant à une coordonnée de texture (même convention que SphereGeometry)
  vec3 depuisUv(vec2 uv) {
    float phi = fract(uv.x) * 6.2831853, theta = (1.0 - uv.y) * 3.14159265;
    return vec3(-cos(phi) * sin(theta), cos(theta), sin(phi) * sin(theta));
  }
`;
const terreVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormale;
  varying vec3 vPosition;
  void main() {
    vUv = uv;
    vNormale = normalize(mat3(modelMatrix) * normal);
    vec4 monde = modelMatrix * vec4(position, 1.0);
    vPosition = monde.xyz;
    gl_Position = projectionMatrix * viewMatrix * monde;
  }`;
const terreFragment = /* glsl */ `
  uniform sampler2D uJour;
  uniform sampler2D uNuit;
  uniform sampler2D uRelief;
  uniform sampler2D uOcean;
  uniform sampler2D uNuages;
  uniform vec3 uSoleil;
  uniform float uDecal;
  varying vec2 vUv;
  varying vec3 vNormale;
  varying vec3 vPosition;
  void main() {
    vec3 N = normalize(vNormale);
    // Relief (normal map) : repère tangent calculé à partir de la normale de la sphère.
    vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), N) + vec3(1e-4, 0.0, 0.0));
    vec3 B = cross(N, T);
    vec3 nm = texture2D(uRelief, vUv).xyz * 2.0 - 1.0;
    vec3 n = normalize(T * nm.x * 0.8 + B * nm.y * 0.8 + N * nm.z);

    float eclairage = dot(n, uSoleil);
    float jour = smoothstep(-0.18, 0.22, dot(N, uSoleil)); // transition jour/nuit (crépuscule)
    vec3 couleurJour = texture2D(uJour, vUv).rgb;
    // Ombre des nuages sur le sol (légèrement décalée, comme le soleil la projette)
    float ombre = smoothstep(0.25, 0.7, texture2D(uNuages, vec2(vUv.x - uDecal + 0.0012, vUv.y)).r);
    vec3 diffus = couleurJour * (max(eclairage, 0.0) * 1.15 + 0.015) * (1.0 - ombre * 0.35);

    // Reflet du soleil sur les océans uniquement (masque « ocean »), net et serré.
    vec3 V = normalize(cameraPosition - vPosition);
    vec3 H = normalize(uSoleil + V);
    float ocean = texture2D(uOcean, vUv).r;
    vec3 reflet = vec3(1.0, 0.93, 0.8) * pow(max(dot(n, H), 0.0), 110.0) * ocean * 0.55 * jour;

    // Lumières des villes, seulement sur la face nuit.
    vec3 villes = texture2D(uNuit, vUv).rgb * vec3(1.0, 0.78, 0.5) * (1.0 - jour) * 1.8;

    // Diffusion atmosphérique sur le bord.
    float bord = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    float crepuscule = smoothstep(0.0, 0.35, jour) * (1.0 - smoothstep(0.35, 0.9, jour));
    vec3 diffusion = mix(vec3(0.3, 0.55, 1.0), vec3(1.0, 0.55, 0.3), crepuscule * 0.35) * bord * jour;

    gl_FragColor = vec4(diffus + reflet + villes + diffusion * 0.6, 1.0);
    #include <colorspace_fragment>
  }`;
const nuagesFragment = /* glsl */ `
  uniform sampler2D uNuages;
  uniform vec3 uSoleil;
  uniform float uDecal;
  varying vec2 vUv;
  varying vec3 vNormale;
  ${bruitGlsl}
  void main() {
    vec2 uv = vec2(vUv.x - uDecal, vUv.y);
    float base = texture2D(uNuages, uv).r;                // répartition générale (carte NASA)
    vec3 p = depuisUv(uv);
    float detail = fbm(p * 22.0);                         // détail fin, net à toute échelle
    float fin = fbm(p * 70.0 + 4.0);                      // effilochage des bords
    // Le détail module la densité (multiplication) : les bords deviennent vaporeux, pas découpés.
    float d = base * (0.45 + 1.1 * detail) * (0.8 + 0.4 * fin);
    float alpha = smoothstep(0.04, 0.5, d);
    float lumiere = smoothstep(-0.15, 0.35, dot(normalize(vNormale), uSoleil));
    vec3 couleur = vec3(0.04 + 0.96 * lumiere) * (0.78 + 0.22 * detail);
    gl_FragColor = vec4(couleur, alpha * 0.9);
    #include <colorspace_fragment>
  }`;
const atmosphereVertex = /* glsl */ `
  varying vec3 vNormale;
  varying vec3 vMonde;
  void main() {
    vNormale = normalize(normalMatrix * normal);
    vMonde = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const atmosphereFragment = /* glsl */ `
  uniform vec3 uSoleil;
  uniform float uForce;
  varying vec3 vNormale;
  varying vec3 vMonde;
  void main() {
    // Liseré fin : intense tout près du bord de la Terre, nul plus loin.
    float i = pow(max(0.75 - dot(vNormale, vec3(0.0, 0.0, 1.0)), 0.0), 6.0);
    float cote = 0.15 + 0.85 * smoothstep(-0.3, 0.6, dot(vMonde, uSoleil)); // presque éteint côté nuit
    gl_FragColor = vec4(vec3(0.35, 0.62, 1.0) * i * cote * 9.0 * uForce, 1.0);
  }`;

function Terre({ hd, palette, kev, children }) {
  const taille = hd ? 4096 : 2048; // 4K sur ordinateur, 2K sur téléphone (mémoire graphique)
  const [jour, nuit, relief, ocean, nuages] = useLoader(THREE.TextureLoader, [
    `textures/terre-jour-${taille}.webp`,
    `textures/terre-nuit-${taille}.webp`,
    'textures/terre-relief-2048.webp',
    'textures/terre-ocean-2048.webp',
    'textures/terre-nuages-1024.webp',
  ]);
  const gl = useThree((s) => s.gl);
  useMemo(() => {
    for (const t of [jour, nuit]) t.colorSpace = THREE.SRGBColorSpace;
    nuages.wrapS = THREE.RepeatWrapping; // les nuages défilent en continu autour du globe
    for (const t of [jour, nuit, relief, ocean, nuages]) {
      t.anisotropy = gl.capabilities.getMaxAnisotropy(); // net même vu en biais (bords du globe)
      t.needsUpdate = true;
    }
  }, [jour, nuit, relief, ocean, nuages, gl]);

  const uniforms = useMemo(() => ({
    uJour: { value: jour }, uNuit: { value: nuit }, uRelief: { value: relief }, uOcean: { value: ocean },
    uNuages: { value: nuages }, uSoleil: { value: SOLEIL.clone() }, uForce: { value: 1 }, uDecal: { value: 0 },
  }), [jour, nuit, relief, ocean, nuages]);
  uniforms.uForce.value = palette.atmosphere;

  // Matériaux créés directement avec three.js : passés en JSX, R3F copierait les « uniforms »
  // et nos mises à jour (dérive des nuages…) n'atteindraient jamais le GPU.
  const materiaux = useMemo(() => ({
    sol: new THREE.ShaderMaterial({ vertexShader: terreVertex, fragmentShader: terreFragment, uniforms }),
    nuages: new THREE.ShaderMaterial({ vertexShader: terreVertex, fragmentShader: nuagesFragment, uniforms, transparent: true, depthWrite: false }),
    atmosphere: new THREE.ShaderMaterial({
      vertexShader: atmosphereVertex, fragmentShader: atmosphereFragment, uniforms,
      side: THREE.BackSide, transparent: true, depthWrite: false, blending: palette.melange,
    }),
  }), [uniforms, palette.melange]);
  useEffect(() => () => Object.values(materiaux).forEach((m) => m.dispose()), [materiaux]);

  const globe = useRef();
  // Orientation de départ : l'Europe face à nous, légèrement côté jour.
  const depart = useMemo(() => {
    const p = surSphere(48, 8);
    return -Math.atan2(p.x, p.z) + 0.35;
  }, []);

  useFrame((state, delta) => {
    globe.current.rotation.y = depart + entree.t * 0.03; // rotation de la Terre (accélérée, sinon invisible)
    uniforms.uDecal.value += (delta * entree.vitesse * 0.006) / (Math.PI * 2); // les nuages dérivent
  });

  const segments = hd ? [192, 96] : [128, 64]; // silhouette parfaitement ronde
  return (
    <group rotation={[0, 0, INCLINAISON_TERRE * 0.6]}>
      <group ref={globe}>
        <mesh>
          <sphereGeometry args={[1, ...segments]} />
          <primitive object={materiaux.sol} attach="material" />
        </mesh>
        <mesh scale={1.01}>
          <sphereGeometry args={[1, ...segments]} />
          <primitive object={materiaux.nuages} attach="material" />
        </mesh>
        {/* Les arcs sont accrochés au globe : ils tournent avec lui. */}
        <Attaques kev={kev} palette={palette} />
      </group>
      <mesh scale={1.045}>
        <sphereGeometry args={[1, 128, 64]} />
        <primitive object={materiaux.atmosphere} attach="material" />
      </mesh>
      {children}
    </group>
  );
}

// ---------------------------------------------------------------- arcs d'attaque
// Chaque arc est un vrai tube 3D (et non une ligne WebGL d'1 pixel, toujours crénelée) :
// net, d'épaisseur régulière, lissé par l'anticrénelage. Le shader ne garde que la portion
// [uDebut, uFin] du tube, avec une traînée qui s'efface vers l'arrière.
const POINTS_ARC = 64;
const RAYON_ARC = 0.0045;
const arcVertex = /* glsl */ `
  varying float vT;
  void main() { vT = uv.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const arcFragment = /* glsl */ `
  uniform vec3 uCouleur;
  uniform float uDebut;
  uniform float uFin;
  varying float vT;
  void main() {
    if (vT < uDebut || vT > uFin) discard;
    float a = smoothstep(uDebut, uFin, vT);
    gl_FragColor = vec4(uCouleur * (0.55 + 0.9 * a), a);
    #include <colorspace_fragment>
  }`;

function Arc({ graine, couleur, palette }) {
  const invalidate = useThree((s) => s.invalidate);
  const tube = useRef();
  const tete = useRef();
  const impact = useRef();
  const etat = useMemo(() => ({ r: aleatoire(graine), progres: 0, vitesse: 0.4, pause: 0, points: [] }), [graine]);
  const uniforms = useMemo(() => ({ uCouleur: { value: new THREE.Color() }, uDebut: { value: 0 }, uFin: { value: 0 } }), []);
  uniforms.uCouleur.value.set(couleur);
  const materiau = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: arcVertex, fragmentShader: arcFragment, uniforms, transparent: true, depthWrite: false, blending: palette.melange,
  }), [uniforms, palette.melange]);
  useEffect(() => () => materiau.dispose(), [materiau]);
  const tmp = useMemo(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), axe: new THREE.Vector3(), z: new THREE.Vector3(0, 0, 1) }), []);

  // Nouveau trajet : deux villes éloignées, arc en grand cercle qui s'élève avec la distance.
  const nouveau = () => {
    const { r } = etat;
    let i, j, angle;
    do {
      i = Math.floor(r() * VILLES.length); j = Math.floor(r() * VILLES.length);
      surSphere(...VILLES[i], 1, tmp.a); surSphere(...VILLES[j], 1, tmp.b);
      angle = tmp.a.angleTo(tmp.b);
    } while (i === j || angle < 0.5 || angle > 3.0);
    const hauteur = 0.04 + (angle / Math.PI) * 0.2;
    tmp.axe.crossVectors(tmp.a, tmp.b).normalize();
    etat.points = Array.from({ length: POINTS_ARC }, (_, k) => {
      const t = k / (POINTS_ARC - 1);
      return tmp.a.clone().applyAxisAngle(tmp.axe, angle * t).multiplyScalar(1.004 + Math.sin(Math.PI * t) * hauteur);
    });
    const ancienne = tube.current.geometry;
    tube.current.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(etat.points), 96, RAYON_ARC, 8, false);
    ancienne.dispose();
    // L'impact se pose à plat sur la ville d'arrivée.
    impact.current.position.copy(tmp.b).multiplyScalar(1.005);
    impact.current.quaternion.setFromUnitVectors(tmp.z, tmp.b);
    etat.vitesse = 0.28 + r() * 0.3;
    etat.progres = 0;
    etat.pause = r() * 1.5;
  };
  useEffect(() => {
    nouveau(); etat.progres = 0.3 + etat.r() * 0.65; etat.pause = 0;
    invalidate(); // redessine : en mode figé, la scène n'est rendue qu'à la demande
    const t = tube.current;
    return () => t.geometry.dispose();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useFrame((_, delta) => {
    if (!etat.points.length) return; // trajet pas encore calculé (toute première image)
    const dt = delta * entree.vitesse;
    if (etat.pause > 0) { etat.pause -= dt; tube.current.visible = tete.current.visible = impact.current.visible = false; return; }
    etat.progres += dt * etat.vitesse;
    const p = etat.progres;
    // Traînée : une portion du tube qui avance de la ville de départ vers la ville d'arrivée.
    uniforms.uFin.value = Math.min(p, 1);
    uniforms.uDebut.value = Math.max(0, p - 0.38);
    tube.current.visible = uniforms.uFin.value > uniforms.uDebut.value;
    tete.current.visible = p < 1;
    if (p < 1) tete.current.position.copy(etat.points[Math.min(POINTS_ARC - 1, Math.round(p * (POINTS_ARC - 1)))]);
    // Impact : un anneau qui s'élargit et s'efface à l'arrivée.
    const k = (p - 1) / 0.45;
    impact.current.visible = k > 0 && k < 1;
    if (impact.current.visible) {
      impact.current.scale.setScalar(0.01 + k * 0.07);
      impact.current.material.opacity = (1 - k) * 0.9;
    }
    if (p > 1.45) nouveau();
  });

  const props = { color: couleur, transparent: true, depthWrite: false, blending: palette.melange, toneMapped: false };
  return (
    <group>
      <mesh ref={tube}>
        <bufferGeometry />
        <primitive object={materiau} attach="material" />
      </mesh>
      <mesh ref={tete}>
        <sphereGeometry args={[0.011, 16, 16]} />
        <meshBasicMaterial {...props} />
      </mesh>
      <mesh ref={impact}>
        <ringGeometry args={[0.78, 1, 64]} />
        <meshBasicMaterial {...props} side={THREE.DoubleSide} opacity={0} />
      </mesh>
    </group>
  );
}

function Attaques({ kev, palette }) {
  const nombre = Math.min(6 + kev, 26); // plus de failles exploitées = plus d'attaques visibles
  const partAlerte = Math.min(kev / 15, 1) * 0.7;
  return Array.from({ length: nombre }, (_, i) => (
    <Arc key={i} graine={1000 + i * 77} palette={palette}
      couleur={i / nombre < partAlerte ? palette.alerte : palette.calme} />
  ));
}

// ---------------------------------------------------------------- satellites
/** Textures dessinées une fois dans un canvas : cellules des panneaux solaires, isolant doré froissé. */
function texturesSatellite() {
  const panneau = document.createElement('canvas');
  panneau.width = 512; panneau.height = 256;
  let c = panneau.getContext('2d');
  c.fillStyle = '#9aa3ad'; c.fillRect(0, 0, 512, 256); // cadre et joints argentés
  const r = aleatoire(5);
  for (let x = 0; x < 12; x++) {
    for (let y = 0; y < 5; y++) {
      const g = c.createLinearGradient(0, 0, 40, 48);
      const l = 18 + r() * 8;
      g.addColorStop(0, `hsl(222 60% ${l + 8}%)`); g.addColorStop(1, `hsl(225 65% ${l}%)`);
      c.fillStyle = g;
      c.fillRect(6 + x * 42, 6 + y * 49, 38, 45);
    }
  }
  const dore = document.createElement('canvas');
  dore.width = dore.height = 256;
  c = dore.getContext('2d');
  c.fillStyle = '#c99a3a'; c.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 260; i++) { // facettes du film isolant (MLI) froissé
    c.fillStyle = `hsl(${38 + r() * 10} ${60 + r() * 25}% ${35 + r() * 35}%)`;
    c.beginPath();
    const x = r() * 256, y = r() * 256;
    c.moveTo(x, y); c.lineTo(x + (r() - 0.5) * 60, y + (r() - 0.5) * 60); c.lineTo(x + (r() - 0.5) * 60, y + (r() - 0.5) * 60);
    c.fill();
  }
  const tex = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  return { panneau: tex(panneau, true), dore: tex(dore, true), relief: tex(dore, false) };
}

// Antenne parabolique : profil de parabole tourné autour de l'axe (LatheGeometry).
const PROFIL_PARABOLE = Array.from({ length: 12 }, (_, i) => new THREE.Vector2((i / 11) * 0.42, ((i / 11) * 0.42) ** 2 * 1.4));

function Satellite({ orbite, tex }) {
  const ref = useRef();
  useFrame((_, delta) => {
    const a = orbite.phase + entree.t * orbite.vitesse;
    const m = ref.current;
    m.position.set(Math.cos(a) * orbite.rayon, 0, Math.sin(a) * orbite.rayon);
    m.rotation.y = -a; // toujours orienté dans le sens de la marche
    m.rotation.x += delta * entree.vitesse * 0.15;
  });
  return (
    <group rotation={orbite.inclinaison}>
      <group ref={ref} scale={0.026}>
        {/* Corps couvert d'isolant doré froissé */}
        <mesh>
          <boxGeometry args={[0.9, 0.9, 1.3]} />
          <meshStandardMaterial map={tex.dore} bumpMap={tex.relief} bumpScale={0.6} metalness={1} roughness={0.33} />
        </mesh>
        {/* Mâts et panneaux solaires */}
        <mesh rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.035, 0.035, 1.3, 12]} />
          <meshStandardMaterial color="#b8bec5" metalness={1} roughness={0.35} />
        </mesh>
        {[-1, 1].map((cote) => (
          <mesh key={cote} position={[cote * 1.85, 0, 0]}>
            <boxGeometry args={[2.4, 0.03, 1.0]} />
            <meshStandardMaterial map={tex.panneau} metalness={0.55} roughness={0.22} />
          </mesh>
        ))}
        {/* Antenne parabolique sur son pied */}
        <mesh position={[0, 0.58, 0]}>
          <cylinderGeometry args={[0.03, 0.03, 0.25, 10]} />
          <meshStandardMaterial color="#d9dde1" metalness={0.8} roughness={0.3} />
        </mesh>
        <mesh position={[0, 0.7, 0]}>
          <latheGeometry args={[PROFIL_PARABOLE, 32]} />
          <meshStandardMaterial color="#eef0f2" metalness={0.35} roughness={0.4} side={THREE.DoubleSide} />
        </mesh>
      </group>
    </group>
  );
}

function Satellites({ nombre }) {
  const tex = useMemo(texturesSatellite, []);
  useEffect(() => () => Object.values(tex).forEach((t) => t.dispose()), [tex]);
  const orbites = useMemo(() => {
    const r = aleatoire(23);
    return Array.from({ length: Math.min(nombre, 12) }, (_, i) => ({
      rayon: 1.28 + r() * 0.35,
      vitesse: 0.12 + r() * 0.12,
      phase: i * 2.399,
      inclinaison: [(r() - 0.5) * 1.6, r() * Math.PI, (r() - 0.5) * 0.6],
    }));
  }, [nombre]);
  return orbites.map((o, i) => <Satellite key={i} orbite={o} tex={tex} />);
}

// ---------------------------------------------------------------- Lune
function Lune() {
  const texture = useLoader(THREE.TextureLoader, 'textures/lune-1024.webp');
  useMemo(() => { texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8; }, [texture]);
  const ref = useRef();
  const viewport = useThree((s) => s.viewport);
  useFrame((_, delta) => {
    const m = ref.current;
    // Très loin : elle monte 4 fois moins vite que la page (parallaxe de profondeur).
    const monte = (entree.defile / innerHeight) * viewport.height * 0.25;
    m.position.set(-viewport.width * 0.3, viewport.height * 0.36 + monte, -3);
    m.rotation.y += delta * entree.vitesse * 0.01;
  });
  return (
    <mesh ref={ref}>
      <sphereGeometry args={[0.085, 64, 32]} />
      <meshStandardMaterial map={texture} roughness={1} metalness={0} envMapIntensity={0} />
    </mesh>
  );
}

// ---------------------------------------------------------------- placement dans l'en-tête
function Ancre({ fige, children }) {
  const ref = useRef();
  const viewport = useThree((s) => s.viewport);
  const taille = useThree((s) => s.size);
  useFrame((_, delta) => {
    const { width: W, height: H } = taille;
    const large = W >= 768;
    const diam = large ? Math.min(W * 0.54, 736) * 0.66 : W * 0.6;
    const cx = large ? W - Math.min(W * 0.54, 736) / 2 : W * 0.76;
    const cy = (large ? entree.hauteurEntete / 2 : 8 + W * 0.46) - entree.defile;
    const a = ref.current;
    a.visible = cy + diam > -H * 0.3;
    a.position.set((cx / W - 0.5) * viewport.width, (0.5 - cy / H) * viewport.height, 0);
    a.scale.setScalar(((diam / H) * viewport.height) / 2);
    if (!fige) a.rotation.x = THREE.MathUtils.damp(a.rotation.x, (entree.py * 0.12 + (entree.defile / H) * 0.25) * entree.parallaxe, 8, delta);
  });
  return <group ref={ref}>{children}</group>;
}

// ---------------------------------------------------------------- la scène
export default function Fond3D({ kev, ouverts, theme, animation = 'auto' }) {
  const reduit = useMedia('(prefers-reduced-motion: reduce)');
  const mobile = useMedia('(pointer: coarse), (max-width: 47.99rem)');
  const actif = useOngletActif();
  const palette = PALETTES[theme] ?? PALETTES.sombre;
  const mode = animation === 'auto' ? (reduit ? 'doux' : 'plein') : animation;
  const fige = mode === 'fige';
  const anime = actif && !fige;
  Object.assign(entree, MODES[mode] ?? MODES.plein);

  const [qualite, setQualite] = useState(3);
  const baisser = () => setQualite((q) => Math.max(0, q - 1));
  const hd = useMemo(() => !mobile, []); // eslint-disable-line react-hooks/exhaustive-deps -- textures choisies une fois
  const bloom = !mobile && theme === 'sombre' && qualite === 3;
  // Résolution : celle de l'écran (jusqu'à 2× sur écran Retina / HiDPI), jamais en dessous de 1×.
  const ecran = globalThis.devicePixelRatio || 1;
  const dpr = Math.max(1, Math.min(ecran, qualite >= 2 ? 2 : qualite === 1 ? 1.5 : 1.25));

  useEffect(() => {
    mesurerEntete();
    suivreDefilement();
    addEventListener('pointermove', suivrePointeur, { passive: true });
    addEventListener('scroll', suivreDefilement, { passive: true });
    addEventListener('resize', mesurerEntete);
    return () => {
      removeEventListener('pointermove', suivrePointeur);
      removeEventListener('scroll', suivreDefilement);
      removeEventListener('resize', mesurerEntete);
    };
  }, []);
  useEffect(() => { requestAnimationFrame(mesurerEntete); }, [kev, ouverts]);

  return (
    <div className="fond3d" aria-hidden="true">
      <Canvas
        frameloop={anime ? 'always' : 'demand'}
        dpr={dpr}
        camera={{ position: [0, 0, 7], fov: 40, near: 0.1, far: 100 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
        style={{ pointerEvents: 'none' }}
      >
        <Temps />
        <Moniteur qualite={qualite} onBaisse={baisser} />
        <Camera fige={fige} />
        <Environnement />
        <ambientLight intensity={0.08} />
        <directionalLight position={SOLEIL.clone().multiplyScalar(10)} intensity={3} />
        {palette.etoiles && <Etoiles nombre={(mobile ? 1400 : 2600) >> (qualite === 0 ? 1 : 0)} />}
        <Suspense fallback={null}>
          <Lune />
          <Ancre fige={fige}>
            <Terre hd={hd} palette={palette} kev={kev}>
              <Satellites nombre={ouverts} />
            </Terre>
          </Ancre>
        </Suspense>
        {bloom && (
          // La scène est rendue en pleine résolution avec anticrénelage 4× ; seule la lueur
          // (un flou par nature) est calculée en demi-résolution.
          <EffectComposer multisampling={4}>
            <Bloom intensity={0.6} luminanceThreshold={0.65} luminanceSmoothing={0.25} mipmapBlur radius={0.6} resolutionScale={0.5} />
          </EffectComposer>
        )}
      </Canvas>
    </div>
  );
}
