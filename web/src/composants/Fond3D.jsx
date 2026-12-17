// Fond 3D FIXE derrière toute la page, animé en continu (chargé à part, après le journal).
//  - ShaderGradient : relief liquide très lent, qui se réchauffe avec le nombre de failles KEV ;
//  - réseau de nœuds (le parc) avec des paquets de données qui circulent sur les liens ;
//  - champ de particules en profondeur ;
//  - « noyau de menace » dans l'en-tête : il bat plus vite et vire à l'orange avec les KEV,
//    un satellite par faille à patcher non lue de la semaine.
// Le défilement anime la scène (parallaxe, rotation du réseau) : elle ne s'arrête jamais
// tant que la page est affichée ; seulement quand l'app passe en arrière-plan.
// Bloom (vraie lueur, post-traitement) sur ordinateur uniquement ; sur mobile, lueur simulée.
import * as THREE from 'three';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { EffectComposer, Bloom } from '@react-three/postprocessing';
import { ShaderGradient, ShaderGradientCanvas } from '@shadergradient/react';

// ShaderGradient 2.4 inclut un morceau de shader retiré des versions récentes de three.js.
if (!('cube_uv_reflection_fragment' in THREE.ShaderChunk)) THREE.ShaderChunk.cube_uv_reflection_fragment = '';

const PALETTES = {
  sombre: {
    calme: '#c6ff3d', alerte: '#ff5a1f', reseau: '#7f9c86', particules: '#9fb8a6',
    melange: THREE.AdditiveBlending, halo: 1,
    fond: { color1: '#25361a', color2: '#0b0e0c', color3: '#14201b', brightness: 1 },
    fondChaud: '#3a2414',
  },
  clair: {
    calme: '#3d6a00', alerte: '#c2360a', reseau: '#6b7a6e', particules: '#7d8a80',
    melange: THREE.NormalBlending, halo: 0.45,
    fond: { color1: '#cfdcbc', color2: '#eceee7', color3: '#dfe3d6', brightness: 1.1 },
    fondChaud: '#ecd3c0',
  },
};

// ---------------------------------------------------------------- état partagé hors React
// (lu dans useFrame à chaque image : aucun re-rendu React pendant l'animation)
const entree = { px: 0, py: 0, defile: 0, hauteurEntete: 600, t: 0, vitesse: 1, parallaxe: 1 };
// Vitesse de la scène selon le mode d'animation : pleine, douce (système qui demande de
// réduire les animations) ou figée. La parallaxe liée au défilement n'existe qu'en mode plein.
const MODES = { plein: { vitesse: 1, parallaxe: 1 }, doux: { vitesse: 0.35, parallaxe: 0 }, fige: { vitesse: 0, parallaxe: 0 } };

/**
 * Qualité adaptative : mesure les images par seconde (par fenêtres de 1,5 s).
 * Sous 50 i/s, on baisse d'un cran ; jamais de remontée (évite les va-et-vient).
 * Une scène trop lourde fait attendre le navigateur, et le défilement devient lent.
 */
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
    if (m.ignore > 0) { m.ignore--; return; } // les premières secondes (chargement) ne comptent pas
    if (fps < 50 && qualite > 0) { m.ignore = 1; onBaisse(); }
  });
  return null;
}

/** Avance le « temps de la scène » : premier composant du Canvas, donc mis à jour en premier. */
function Temps() {
  useFrame((_, delta) => { entree.t += Math.min(delta, 0.1) * entree.vitesse; });
  return null;
}
function suivrePointeur(e) {
  entree.px = (e.clientX / innerWidth) * 2 - 1;
  entree.py = (e.clientY / innerHeight) * 2 - 1;
}
function suivreDefilement() { entree.defile = scrollY; }
function mesurerEntete() { entree.hauteurEntete = document.querySelector('.console')?.offsetHeight || innerHeight * 0.85; }

// Générateur aléatoire « à graine » : le réseau a toujours la même forme.
function aleatoire(graine) {
  return () => {
    graine |= 0; graine = (graine + 0x6d2b79f5) | 0;
    let t = Math.imul(graine ^ (graine >>> 15), 1 | graine);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Lissage « doux » (début et fin lents) entre 0 et 1. */
const doux = (x) => x * x * (3 - 2 * x);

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

// ---------------------------------------------------------------- réseau de nœuds
function Reseau({ nbNoeuds, nbPaquets, palette, partAlerte }) {
  const groupe = useRef();
  const paquetsGeo = useRef();

  // Nœuds dans une coquille sphérique autour de la caméra, reliés à leurs 2 plus proches voisins.
  const { noeuds, liens, voisins } = useMemo(() => {
    const r = aleatoire(42);
    const pos = [];
    for (let i = 0; i < nbNoeuds; i++) {
      const u = r() * 2 - 1, phi = r() * Math.PI * 2, rayon = 5 + r() * 5.5;
      const s = Math.sqrt(1 - u * u);
      pos.push(new THREE.Vector3(Math.cos(phi) * s * rayon, u * rayon * 0.8, Math.sin(phi) * s * rayon));
    }
    const cles = new Set();
    const liens = [];
    const voisins = pos.map(() => []);
    pos.forEach((p, i) => {
      pos.map((q, j) => [j, p.distanceToSquared(q)]).filter(([j]) => j !== i)
        .sort((a, b) => a[1] - b[1]).slice(0, 2)
        .forEach(([j]) => {
          const cle = i < j ? `${i}-${j}` : `${j}-${i}`;
          if (cles.has(cle)) return;
          cles.add(cle);
          liens.push([i, j]);
          voisins[i].push(j);
          voisins[j].push(i);
        });
    });
    return { noeuds: pos, liens, voisins };
  }, [nbNoeuds]);

  const geoNoeuds = useMemo(() => new Float32Array(noeuds.flatMap((p) => [p.x, p.y, p.z])), [noeuds]);
  const geoLiens = useMemo(
    () => new Float32Array(liens.flatMap(([a, b]) => [noeuds[a].x, noeuds[a].y, noeuds[a].z, noeuds[b].x, noeuds[b].y, noeuds[b].z])),
    [liens, noeuds],
  );

  // Paquets : ils se promènent de nœud en nœud le long des liens (marche aléatoire).
  const paquets = useMemo(() => {
    const r = aleatoire(7);
    return Array.from({ length: nbPaquets }, () => {
      const de = Math.floor(r() * noeuds.length);
      return { de, vers: voisins[de][0], s: r(), vitesse: 0.9 + r() * 1.4 };
    });
  }, [nbPaquets, noeuds, voisins]);
  const posPaquets = useMemo(() => new Float32Array(nbPaquets * 3), [nbPaquets]);
  const couleursPaquets = useMemo(() => {
    const c = new Float32Array(nbPaquets * 3);
    const calme = new THREE.Color(palette.calme), alerte = new THREE.Color(palette.alerte);
    for (let i = 0; i < nbPaquets; i++) (i / nbPaquets < partAlerte ? alerte : calme).toArray(c, i * 3);
    return c;
  }, [nbPaquets, palette, partAlerte]);

  const tmp = useMemo(() => new THREE.Vector3(), []);
  useFrame((state, delta) => {
    const g = groupe.current;
    // Rotation continue + rotation liée au défilement : le réseau défile en profondeur.
    const dt = delta * entree.vitesse;
    const d = (entree.defile / innerHeight) * entree.parallaxe;
    g.rotation.y += dt * 0.02;
    g.rotation.x = THREE.MathUtils.damp(g.rotation.x, d * 0.12, 10, delta);
    g.position.y = THREE.MathUtils.damp(g.position.y, Math.sin(d * 0.35) * 0.6, 10, delta);

    paquets.forEach((p, i) => {
      const a = noeuds[p.de], b = noeuds[p.vers];
      p.s += (dt * p.vitesse) / Math.max(a.distanceTo(b), 0.5);
      if (p.s >= 1) {
        const choix = voisins[p.vers].filter((v) => v !== p.de);
        const suivant = choix.length ? choix[Math.floor(Math.random() * choix.length)] : p.de;
        p.de = p.vers; p.vers = suivant; p.s = 0;
      }
      tmp.copy(noeuds[p.de]).lerp(noeuds[p.vers], doux(p.s)).toArray(posPaquets, i * 3);
    });
    paquetsGeo.current.attributes.position.needsUpdate = true;
  });

  const transparent = { transparent: true, depthWrite: false, blending: palette.melange, toneMapped: false };
  return (
    <group ref={groupe}>
      <lineSegments>
        <bufferGeometry><bufferAttribute attach="attributes-position" args={[geoLiens, 3]} /></bufferGeometry>
        <lineBasicMaterial color={palette.reseau} opacity={0.22} {...transparent} />
      </lineSegments>
      <points>
        <bufferGeometry><bufferAttribute attach="attributes-position" args={[geoNoeuds, 3]} /></bufferGeometry>
        <pointsMaterial color={palette.reseau} size={0.09} sizeAttenuation opacity={0.9} {...transparent} />
      </points>
      {/* Lueur simulée (sans post-traitement) : même nœuds, plus gros, très transparents */}
      <points>
        <bufferGeometry><bufferAttribute attach="attributes-position" args={[geoNoeuds, 3]} /></bufferGeometry>
        <pointsMaterial color={palette.calme} size={0.35} sizeAttenuation opacity={0.06 * palette.halo} {...transparent} />
      </points>
      <points>
        <bufferGeometry ref={paquetsGeo}>
          <bufferAttribute attach="attributes-position" args={[posPaquets, 3]} usage={THREE.DynamicDrawUsage} />
          <bufferAttribute attach="attributes-color" args={[couleursPaquets, 3]} />
        </bufferGeometry>
        <pointsMaterial vertexColors size={0.12} sizeAttenuation opacity={1} {...transparent} />
      </points>
    </group>
  );
}

// ---------------------------------------------------------------- particules
function Particules({ nombre, palette }) {
  const ref = useRef();
  const positions = useMemo(() => {
    const r = aleatoire(3);
    const p = new Float32Array(nombre * 3);
    // Répartis dans une boule autour de la caméra : en tournant, le champ ne se vide jamais.
    for (let i = 0; i < nombre; i++) {
      const u = r() * 2 - 1, phi = r() * Math.PI * 2, rayon = 2 + Math.cbrt(r()) * 12;
      const s = Math.sqrt(1 - u * u);
      p.set([Math.cos(phi) * s * rayon, u * rayon, Math.sin(phi) * s * rayon + 3], i * 3);
    }
    return p;
  }, [nombre]);
  useFrame((state, delta) => {
    const d = (entree.defile / innerHeight) * entree.parallaxe;
    ref.current.rotation.y -= delta * entree.vitesse * 0.008;
    // Parallaxe : le champ tourne avec le défilement (sans fin, donc sans saut).
    ref.current.rotation.x = THREE.MathUtils.damp(ref.current.rotation.x, d * 0.09, 10, delta);
  });
  return (
    <points ref={ref}>
      <bufferGeometry><bufferAttribute attach="attributes-position" args={[positions, 3]} /></bufferGeometry>
      <pointsMaterial color={palette.particules} size={0.028} sizeAttenuation opacity={0.55}
        transparent depthWrite={false} blending={palette.melange} toneMapped={false} />
    </points>
  );
}

// ---------------------------------------------------------------- noyau
function sphereFibonacci(n, rayon) {
  const pos = new Float32Array(n * 3);
  const or = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    pos.set([Math.cos(or * i) * r * rayon, y * rayon, Math.sin(or * i) * r * rayon], i * 3);
  }
  return pos;
}

function Noyau({ kev, ouverts, palette, fige, bloom }) {
  const ancre = useRef();
  const groupe = useRef();
  const coque = useRef();
  const coeur = useRef();
  const halo = useRef();
  const anneaux = useRef();
  const satellites = useRef([]);
  const viewport = useThree((s) => s.viewport);
  const taille = useThree((s) => s.size);

  const intensite = Math.min(kev / 15, 1);
  const couleur = useMemo(
    () => new THREE.Color(palette.calme).lerp(new THREE.Color(palette.alerte), intensite),
    [palette, intensite],
  );
  const frequence = 0.3 + intensite * 0.9; // battements par seconde
  const points = useMemo(() => sphereFibonacci(720, 1.05), []);
  const orbites = useMemo(
    () => Array.from({ length: Math.min(ouverts, 12) }, (_, i) => ({
      rayon: 1.65 + (i % 3) * 0.18,
      vitesse: 0.22 + ((i * 37) % 10) / 45,
      phase: i * 2.399,
      inclinaison: [((i * 53) % 180) * (Math.PI / 180) * 0.6 - 0.5, 0, ((i * 29) % 90) * (Math.PI / 180) - 0.7],
    })),
    [ouverts],
  );

  useFrame((state, delta) => {
    const t = entree.t;
    const dt = delta * entree.vitesse;
    const { width: W, height: H } = taille;
    // Place le noyau dans l'en-tête (en pixels), puis le fait monter avec la page.
    const large = W >= 768;
    const diam = large ? Math.min(W * 0.54, 736) * 0.6 : W * 0.58;
    const cx = large ? W - Math.min(W * 0.54, 736) / 2 : W * 0.76;
    const cy = (large ? entree.hauteurEntete / 2 : 8 + W * 0.48) - entree.defile;
    const a = ancre.current;
    a.visible = cy + diam > -H * 0.2; // hors de l'écran : on ne le dessine plus
    a.position.set((cx / W - 0.5) * viewport.width, (0.5 - cy / H) * viewport.height, 0);
    a.scale.setScalar(((diam / H) * viewport.height) / 2.64);
    if (!a.visible) return;

    const g = groupe.current;
    if (!fige) {
      g.rotation.y += dt * 0.12;
      g.rotation.x = THREE.MathUtils.damp(g.rotation.x, (entree.py * 0.25 + (entree.defile / H) * 0.6) * entree.parallaxe, 8, delta);
      coque.current.rotation.x -= dt * 0.05;
      anneaux.current.rotation.z += dt * 0.3;
    }
    // Battement doux et continu (plus d'impulsion brutale) : une onde lissée, puissance 3.
    const onde = 0.5 + 0.5 * Math.sin(t * frequence * Math.PI * 2);
    const battement = fige ? 0.4 : onde * onde * onde;
    coeur.current.scale.setScalar(0.24 + battement * 0.09);
    halo.current.scale.setScalar(0.45 + battement * 0.5);
    // Avec le bloom, le halo est déjà produit par le post-traitement : on l'atténue.
    halo.current.material.opacity = (0.08 + battement * 0.22) * palette.halo * (bloom ? 0.35 : 1);

    orbites.forEach((o, i) => {
      const m = satellites.current[i];
      if (m) {
        const ang = o.phase + t * o.vitesse;
        m.position.set(Math.cos(ang) * o.rayon, 0, Math.sin(ang) * o.rayon);
        m.rotation.y += dt * 2;
      }
    });
  });

  useEffect(() => { if (fige) groupe.current.rotation.set(0.35, 0.6, 0); }, [fige]);

  const transparent = { transparent: true, depthWrite: false, blending: palette.melange, toneMapped: false };
  return (
    <group ref={ancre}>
      <group ref={groupe}>
        <mesh ref={coque}>
          <icosahedronGeometry args={[1.32, 1]} />
          <meshBasicMaterial color={couleur} wireframe opacity={0.45} {...transparent} />
        </mesh>
        <points>
          <bufferGeometry><bufferAttribute attach="attributes-position" args={[points, 3]} /></bufferGeometry>
          <pointsMaterial color={couleur} size={0.022} sizeAttenuation opacity={0.75} {...transparent} />
        </points>
        <mesh ref={coeur}>
          <icosahedronGeometry args={[1, 3]} />
          <meshBasicMaterial color={couleur} toneMapped={false} />
        </mesh>
        <mesh ref={halo}>
          <sphereGeometry args={[1, 32, 32]} />
          <meshBasicMaterial color={couleur} opacity={0.2} {...transparent} />
        </mesh>
        <group ref={anneaux} rotation={[Math.PI / 2.3, 0, 0]}>
          <mesh>
            <torusGeometry args={[2.15, 0.004, 6, 160]} />
            <meshBasicMaterial color={couleur} opacity={0.55} {...transparent} />
          </mesh>
          <mesh rotation={[0, 0, 1]}>
            <torusGeometry args={[2.35, 0.003, 6, 160, Math.PI * 0.6]} />
            <meshBasicMaterial color={couleur} opacity={0.9} {...transparent} />
          </mesh>
        </group>
        {orbites.map((o, i) => (
          <group key={i} rotation={o.inclinaison}>
            <mesh ref={(m) => { satellites.current[i] = m; }}>
              <octahedronGeometry args={[0.055, 0]} />
              <meshBasicMaterial color={palette.alerte} toneMapped={false} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}

// ---------------------------------------------------------------- caméra
function Camera({ fige }) {
  useFrame((state, delta) => {
    if (fige) return;
    const c = state.camera;
    // Léger suivi du doigt / de la souris + lente respiration : la scène n'est jamais figée.
    const t = entree.t;
    const k = entree.parallaxe; // le suivi de la souris n'existe qu'en mode plein
    c.position.x = THREE.MathUtils.damp(c.position.x, entree.px * 0.35 * k + Math.sin(t * 0.07) * 0.25, 2.5, delta);
    c.position.y = THREE.MathUtils.damp(c.position.y, -entree.py * 0.2 * k + Math.cos(t * 0.05) * 0.15, 2.5, delta);
    c.lookAt(0, 0, 0);
  });
  return null;
}

// ---------------------------------------------------------------- la scène
export default function Fond3D({ kev, ouverts, theme, animation = 'auto' }) {
  const reduit = useMedia('(prefers-reduced-motion: reduce)');
  const mobile = useMedia('(pointer: coarse), (max-width: 47.99rem)');
  const actif = useOngletActif();
  const palette = PALETTES[theme] ?? PALETTES.sombre;
  // « auto » : suit le système. S'il demande de réduire les animations (réglage Windows
  // « Effets d'animation » coupé, par exemple), on ralentit au lieu de tout figer.
  const mode = animation === 'auto' ? (reduit ? 'doux' : 'plein') : animation;
  const fige = mode === 'fige';
  const anime = actif && !fige;
  Object.assign(entree, MODES[mode] ?? MODES.plein);
  const [qualite, setQualite] = useState(3);
  const baisser = () => setQualite((q) => Math.max(0, q - 1));
  // Vrai bloom : seulement sur ordinateur, en thème sombre (sur fond clair, une lueur salit l'image),
  // et seulement si la machine suit (qualité ≥ 2).
  const bloom = !mobile && theme === 'sombre' && qualite >= 2;
  const dpr = Math.min(globalThis.devicePixelRatio || 1, qualite === 3 ? (mobile ? 1.5 : bloom ? 1 : 1.5) : qualite >= 1 ? 1 : 0.75);
  const partAlerte = Math.min(kev / 30, 0.5); // jusqu'à la moitié des paquets en orange

  const color1 = useMemo(
    () => '#' + new THREE.Color(palette.fond.color1).lerp(new THREE.Color(palette.fondChaud), Math.min(kev / 15, 1) * 0.7).getHexString(),
    [palette, kev],
  );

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
  useEffect(() => { requestAnimationFrame(mesurerEntete); }, [kev, ouverts]); // l'en-tête change de taille au chargement

  return (
    <div className="fond3d" aria-hidden="true">
      <div className="fond3d-couche fond3d-gradient">
        {/* Dégradé flou : calculé à demi-résolution, la différence ne se voit pas (4× moins de pixels). */}
        <ShaderGradientCanvas pointerEvents="none" pixelDensity={qualite >= 1 ? 0.5 : 0.35} fov={45} lazyLoad={false} powerPreference="low-power">
          <ShaderGradient
            control="props" type="waterPlane"
            animate={anime ? 'on' : 'off'} uTime={fige ? 2 : 0}
            uSpeed={mode === 'doux' ? 0.04 : 0.1} uStrength={1.8} uDensity={1.3} uFrequency={5.5} uAmplitude={0}
            color1={color1} color2={palette.fond.color2} color3={palette.fond.color3}
            brightness={palette.fond.brightness} reflection={0.1}
            positionX={0} positionY={0} positionZ={0} rotationX={50} rotationY={0} rotationZ={-60}
            cAzimuthAngle={180} cPolarAngle={80} cDistance={2.8} cameraZoom={1}
            lightType="3d" grain="off" enableTransition={false}
          />
        </ShaderGradientCanvas>
      </div>
      <div className="fond3d-couche">
        <Canvas
          frameloop={anime ? 'always' : 'demand'}
          dpr={dpr}
          camera={{ position: [0, 0, 7], fov: 40, near: 0.1, far: 60 }}
          gl={{ antialias: !bloom, alpha: true, powerPreference: 'high-performance' }}
          style={{ pointerEvents: 'none' }}
        >
          <Temps />
          <Moniteur qualite={qualite} onBaisse={baisser} />
          <Camera fige={fige} />
          <Particules nombre={(mobile ? 700 : 1200) >> (qualite === 0 ? 1 : 0)} palette={palette} />
          <Reseau nbNoeuds={mobile ? 46 : 80} nbPaquets={mobile ? 22 : 48} palette={palette} partAlerte={partAlerte} />
          <Noyau kev={kev} ouverts={ouverts} palette={palette} fige={fige} bloom={bloom} />
          {bloom && (
            <EffectComposer multisampling={0} resolutionScale={0.5}>
              <Bloom intensity={0.85} luminanceThreshold={0.15} luminanceSmoothing={0.35} mipmapBlur radius={0.7} resolutionScale={0.5} />
            </EffectComposer>
          )}
        </Canvas>
      </div>
    </div>
  );
}
