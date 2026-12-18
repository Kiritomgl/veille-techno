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

/** Qualité adaptative : sous 50 images/s, on baisse d'un cran (jamais de remontée). */
function Moniteur({ qualite, onBaisse }) {
  const mesure = useRef({ images: 0, debut: 0, ignore: 2 });
  useFrame((state) => {
    const m = mesure.current;
    const maintenant = state.clock.elapsedTime;
    if (!m.debut) m.debut = maintenant;
    m.images++;
    if (maintenant - m.debut < 1.5) return;
    const fps = m.images / (maintenant - m.debut);
    m.images = 0; m.debut = maintenant;
    if (m.ignore > 0) { m.ignore--; return; }
    if (fps < 50 && qualite > 0) { m.ignore = 1; onBaisse(); }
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
  const mat = useRef();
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
    mat.current.uniforms.uTemps.value = entree.t;
  });
  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-taille" args={[tailles, 1]} />
        <bufferAttribute attach="attributes-teinte" args={[teintes, 3]} />
      </bufferGeometry>
      <shaderMaterial ref={mat} vertexShader={etoilesVertex} fragmentShader={etoilesFragment}
        uniforms={{ uTemps: { value: 0 } }} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
    </points>
  );
}

// ---------------------------------------------------------------- la Terre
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
  uniform vec3 uSoleil;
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
    vec3 diffus = couleurJour * (max(eclairage, 0.0) * 1.15 + 0.015);

    // Reflet du soleil sur les océans uniquement (masque « ocean »).
    vec3 V = normalize(cameraPosition - vPosition);
    vec3 H = normalize(uSoleil + V);
    float ocean = texture2D(uOcean, vUv).r;
    vec3 reflet = vec3(1.0, 0.93, 0.8) * pow(max(dot(n, H), 0.0), 110.0) * ocean * 0.55 * jour;

    // Lumières des villes, seulement sur la face nuit.
    vec3 villes = texture2D(uNuit, vUv).rgb * vec3(1.0, 0.78, 0.5) * (1.0 - jour) * 1.8;

    // Diffusion atmosphérique sur le bord (bleu côté jour, orangé au crépuscule).
    float bord = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    float crepuscule = smoothstep(0.0, 0.35, jour) * (1.0 - smoothstep(0.35, 0.9, jour));
    vec3 diffusion = mix(vec3(0.3, 0.55, 1.0), vec3(1.0, 0.55, 0.3), crepuscule * 0.35) * bord * jour;

    gl_FragColor = vec4(diffus + reflet + villes + diffusion * 0.6, 1.0);
    #include <colorspace_fragment>
  }`;
const nuagesFragment = /* glsl */ `
  uniform sampler2D uNuages;
  uniform vec3 uSoleil;
  varying vec2 vUv;
  varying vec3 vNormale;
  varying vec3 vPosition;
  void main() {
    float densite = texture2D(uNuages, vUv).r;
    float lumiere = max(dot(normalize(vNormale), uSoleil), 0.0);
    gl_FragColor = vec4(vec3(lumiere * 0.95 + 0.03), densite * 0.85);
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
  const [jour, nuit, relief, ocean, nuages] = useLoader(THREE.TextureLoader, [
    `textures/terre-jour-${hd ? 2048 : 1024}.webp`,
    `textures/terre-nuit-${hd ? 2048 : 1024}.webp`,
    `textures/terre-relief-${hd ? 2048 : 1024}.webp`,
    'textures/terre-ocean-1024.webp',
    'textures/terre-nuages-1024.webp',
  ]);
  const gl = useThree((s) => s.gl);
  useMemo(() => {
    for (const t of [jour, nuit]) t.colorSpace = THREE.SRGBColorSpace;
    for (const t of [jour, nuit, relief, ocean, nuages]) t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
  }, [jour, nuit, relief, ocean, nuages, gl]);

  const uniforms = useMemo(() => ({
    uJour: { value: jour }, uNuit: { value: nuit }, uRelief: { value: relief }, uOcean: { value: ocean },
    uNuages: { value: nuages }, uSoleil: { value: SOLEIL.clone() }, uForce: { value: 1 },
  }), [jour, nuit, relief, ocean, nuages]);
  uniforms.uForce.value = palette.atmosphere;

  const globe = useRef();
  const couche = useRef();
  // Orientation de départ : l'Europe face à nous, légèrement côté jour.
  const depart = useMemo(() => {
    const p = surSphere(48, 8);
    return -Math.atan2(p.x, p.z) + 0.35;
  }, []);

  useFrame((state, delta) => {
    const dt = delta * entree.vitesse;
    globe.current.rotation.y = depart + entree.t * 0.03; // rotation de la Terre (accélérée, sinon invisible)
    couche.current.rotation.y += dt * 0.006; // les nuages dérivent un peu plus vite que le sol
  });

  return (
    <group rotation={[0, 0, INCLINAISON_TERRE * 0.6]}>
      <group ref={globe}>
        <mesh>
          <sphereGeometry args={[1, hd ? 128 : 72, hd ? 64 : 36]} />
          <shaderMaterial vertexShader={terreVertex} fragmentShader={terreFragment} uniforms={uniforms} />
        </mesh>
        <group ref={couche}>
          <mesh scale={1.012}>
            <sphereGeometry args={[1, hd ? 96 : 64, hd ? 48 : 32]} />
            <shaderMaterial vertexShader={terreVertex} fragmentShader={nuagesFragment} uniforms={uniforms}
              transparent depthWrite={false} />
          </mesh>
        </group>
        {/* Les arcs sont accrochés au globe : ils tournent avec lui. */}
        <Attaques kev={kev} palette={palette} />
      </group>
      <mesh scale={1.045}>
        <sphereGeometry args={[1, 64, 32]} />
        <shaderMaterial vertexShader={atmosphereVertex} fragmentShader={atmosphereFragment} uniforms={uniforms}
          side={THREE.BackSide} transparent depthWrite={false} blending={palette.melange} />
      </mesh>
      {children}
    </group>
  );
}

// ---------------------------------------------------------------- arcs d'attaque
const POINTS_ARC = 64;

function Arc({ graine, couleur, palette }) {
  const ligne = useRef();
  const tete = useRef();
  const impact = useRef();
  const etat = useMemo(() => ({ r: aleatoire(graine), progres: 0, vitesse: 0.4, pause: 0 }), [graine]);
  const positions = useMemo(() => new Float32Array(POINTS_ARC * 3), []);
  const tmp = useMemo(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), p: new THREE.Vector3(), axe: new THREE.Vector3() }), []);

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
    for (let k = 0; k < POINTS_ARC; k++) {
      const t = k / (POINTS_ARC - 1);
      tmp.p.copy(tmp.a).applyAxisAngle(tmp.axe, angle * t); // vrai grand cercle
      tmp.p.multiplyScalar(1.004 + Math.sin(Math.PI * t) * hauteur).toArray(positions, k * 3);
    }
    ligne.current.geometry.attributes.position.needsUpdate = true;
    ligne.current.geometry.computeBoundingSphere();
    // L'impact se pose à plat sur la ville d'arrivée.
    impact.current.position.copy(tmp.b).multiplyScalar(1.006);
    impact.current.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tmp.b);
    etat.vitesse = 0.28 + r() * 0.3;
    etat.progres = 0;
    etat.pause = r() * 1.5;
  };
  useEffect(() => { nouveau(); etat.progres = etat.r() * 1.4; etat.pause = 0; }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useFrame((_, delta) => {
    const dt = delta * entree.vitesse;
    if (etat.pause > 0) { etat.pause -= dt; ligne.current.visible = tete.current.visible = impact.current.visible = false; return; }
    etat.progres += dt * etat.vitesse;
    const p = etat.progres;
    // Traînée : un segment qui avance de la ville de départ vers la ville d'arrivée.
    const fin = Math.min(p, 1), debut = Math.max(0, p - 0.38);
    const i0 = Math.floor(debut * (POINTS_ARC - 1)), i1 = Math.ceil(fin * (POINTS_ARC - 1));
    ligne.current.visible = i1 > i0;
    ligne.current.geometry.setDrawRange(i0, Math.max(0, i1 - i0 + 1));
    tete.current.visible = p < 1;
    if (p < 1) tete.current.position.fromArray(positions, i1 * 3);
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
      <line ref={ligne}>
        <bufferGeometry><bufferAttribute attach="attributes-position" args={[positions, 3]} usage={THREE.DynamicDrawUsage} /></bufferGeometry>
        <lineBasicMaterial {...props} opacity={0.9} />
      </line>
      <mesh ref={tete}>
        <sphereGeometry args={[0.009, 8, 8]} />
        <meshBasicMaterial {...props} />
      </mesh>
      <mesh ref={impact}>
        <ringGeometry args={[0.7, 1, 32]} />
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
function Satellite({ orbite }) {
  const ref = useRef();
  useFrame((_, delta) => {
    const a = orbite.phase + entree.t * orbite.vitesse;
    const m = ref.current;
    m.position.set(Math.cos(a) * orbite.rayon, 0, Math.sin(a) * orbite.rayon);
    m.rotation.y = -a; // toujours orienté dans le sens de la marche
    m.rotation.x += delta * entree.vitesse * 0.2;
  });
  return (
    <group rotation={orbite.inclinaison}>
      <group ref={ref} scale={0.02}>
        {/* Corps couvert d'isolant doré */}
        <mesh>
          <boxGeometry args={[0.9, 0.9, 1.3]} />
          <meshStandardMaterial color="#c9a24a" metalness={1} roughness={0.32} />
        </mesh>
        {/* Panneaux solaires */}
        {[-1, 1].map((cote) => (
          <group key={cote} position={[cote * 1.75, 0, 0]}>
            <mesh>
              <boxGeometry args={[2.4, 0.04, 0.95]} />
              <meshStandardMaterial color="#1d2c55" metalness={0.75} roughness={0.28} />
            </mesh>
            <mesh position={[-cote * 1.25, 0, 0]}>
              <boxGeometry args={[0.15, 0.06, 0.06]} />
              <meshStandardMaterial color="#9aa1a8" metalness={1} roughness={0.4} />
            </mesh>
          </group>
        ))}
        {/* Antenne parabolique */}
        <mesh position={[0, 0.62, 0.2]} rotation={[Math.PI / 5, 0, 0]}>
          <coneGeometry args={[0.38, 0.22, 20, 1, true]} />
          <meshStandardMaterial color="#e6e8ea" metalness={0.6} roughness={0.35} side={THREE.DoubleSide} />
        </mesh>
      </group>
    </group>
  );
}

function Satellites({ nombre }) {
  const orbites = useMemo(() => {
    const r = aleatoire(23);
    return Array.from({ length: Math.min(nombre, 12) }, (_, i) => ({
      rayon: 1.28 + r() * 0.35,
      vitesse: 0.12 + r() * 0.12,
      phase: i * 2.399,
      inclinaison: [(r() - 0.5) * 1.6, r() * Math.PI, (r() - 0.5) * 0.6],
    }));
  }, [nombre]);
  return orbites.map((o, i) => <Satellite key={i} orbite={o} />);
}

// ---------------------------------------------------------------- Lune
function Lune() {
  const texture = useLoader(THREE.TextureLoader, 'textures/lune-512.webp');
  useMemo(() => { texture.colorSpace = THREE.SRGBColorSpace; }, [texture]);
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
      <sphereGeometry args={[0.085, 48, 24]} />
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
  const bloom = !mobile && theme === 'sombre' && qualite >= 2;
  const dpr = Math.min(globalThis.devicePixelRatio || 1, qualite === 3 ? 1.5 : qualite >= 1 ? 1.25 : 1);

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
        gl={{ antialias: !bloom, alpha: true, powerPreference: 'high-performance' }}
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
          <EffectComposer multisampling={0} resolutionScale={0.5}>
            <Bloom intensity={0.7} luminanceThreshold={0.6} luminanceSmoothing={0.3} mipmapBlur radius={0.65} resolutionScale={0.5} />
          </EffectComposer>
        )}
      </Canvas>
    </div>
  );
}
