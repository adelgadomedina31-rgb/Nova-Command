/**
 * Historia de cada nave, defensa, edificio e investigación: lo que se lee en su
 * ficha. Texto provisional hasta que se cierre la ambientación del juego.
 */
export const LORE: Record<string, string> = {
  // ───────────── Naves militares ─────────────
  caza_ligero:
    "El caballo de batalla de todas las flotas desde la primera expansión. Un piloto, un reactor de combustión y cuatro cañones de 20 mm: no aguanta un impacto serio, pero en escuadrones de diez satura a cualquier nave que no lleve antiaéreas. Los veteranos dicen que un caza ligero se paga solo si se lleva por delante un carguero.",
  interceptor:
    "Diseñado para cazar cazas. Su motor sobredimensionado y su ordenador de tiro le permiten encadenar ráfagas contra blancos pequeños y rápidos, y alcanzar a los cargueros que intentan huir. Es frágil: frente a una fragata bien armada dura poco.",
  caza_bombardero:
    "Un caza con panza de bombardero. Lleva menos cañones que un caza ligero, pero sus cargas pesadas abren cascos de fragatas y castigan defensas ligeras. Necesita cobertura: sin escolta, las antiaéreas lo derriban antes de soltar la carga.",
  fragata:
    "La nave más pequeña con tripulación de verdad. Un cañón principal de 120 mm, baterías ligeras y un par de lanzamisiles la convierten en la navaja suiza de las flotas jóvenes: lo bastante dura para escoltar convoyes y lo bastante barata para perder alguna.",
  fragata_escolta:
    "Una fragata reconvertida para proteger a otras naves. Cambia potencia de fuego por antiaéreas y sensores, y se pega a cargueros y mineras para quitarles de encima cazas y misiles.",
  destructor:
    "Nació para acabar con los enjambres de cazas. Doce antiaéreas, láseres ligeros y misiles hacen de cada destructor un paraguas para la flota. Contra cruceros se queda corto: su blindaje está pensado para metralla, no para artillería.",
  crucero:
    "El núcleo de una flota seria. Láseres pesados de largo alcance, una batería de 120 mm, misiles y veinte antiaéreas: dispara a todo y aguanta casi todo. Es caro y lento de construir, y cada uno perdido se nota durante semanas.",
  crucero_pesado:
    "Un crucero con cañones de riel de largo alcance. Empieza a disparar antes que nadie y castiga cruceros y naves grandes desde una distancia a la que pocos responden. Sus versiones especializadas cambian cañones por blindaje o por motores.",
  crucero_batalla:
    "Más rápido que un acorazado y mejor armado que un crucero. Persigue, alcanza y destroza. Su punto flaco es el blindaje: si lo atrapan en una pelea larga, pierde contra naves de línea más pesadas.",
  acorazado:
    "Una montaña de blindaje con cañones de plasma. Ocho piezas pesadas hunden cualquier cosa de su tamaño y cuarenta antiaéreas mantienen lejos a los cazas. Lento, carísimo y casi imposible de abatir sin torpedos o artillería pesada.",
  bombardero_linea:
    "Una nave de línea hecha para atacar planetas. Bajo su casco lleva bombas orbitales que pulverizan búnkeres, cañones y escudos de superficie. Contra flotas es un estorbo: hay que escoltarlo hasta la órbita.",
  dreadnought:
    "El primer casco XL que salió de un astillero orbital. Su artillería pesada dispara proyectiles del tamaño de un carguero y su blindaje aguanta salvas enteras. Cuando un dreadnought entra en un sistema, los piratas cambian de rumbo.",
  portanaves:
    "Una base volante. Lanza oleadas de cazas propios, lleva su taller, sus pañoles y su hélix, y coordina a toda la flota desde el centro de la formación. Su armamento directo es modesto: su fuerza está en lo que lleva dentro.",
  titan:
    "La nave más grande que se puede construir. Lanzas de plasma capaces de partir un acorazado, decenas de cañones pesados y ochenta antiaéreas. Hacerlo cuesta lo que una colonia entera y tarda meses: perderlo es una derrota que se recuerda.",

  // ───────────── Transporte ─────────────
  carguero_ligero:
    "El carguero de toda la vida. Una bodega de 5.000 de mena, motores de combustión y cero armas. Transporta minerales y refinados entre colonias, recoge el botín de los asaltos y es el primer blanco de cualquier pirata.",
  transporte_rapido:
    "Poca bodega y mucho motor. Sirve para llevar a tiempo lo urgente: el silicio que falta para una obra o las aleaciones que piden en el mercado vecino.",
  carguero_mediano:
    "El término medio de las rutas comerciales. Lleva más del doble que un carguero ligero y gasta poco hélix. Sin escolta sigue siendo una presa fácil.",
  transporte_blindado:
    "Un carguero con blindaje de fragata. Aguanta las emboscadas de las zonas sin ley el tiempo justo para que llegue la escolta.",
  carguero_pesado:
    "Primer transporte L: además de su bodega de mena tiene tanques de carga para hélix y un pañol de munición separados. Puede abastecer a una luna o a una colonia con todo a la vez.",
  granelero:
    "Un casco gigante lleno de bodegas. Mueve el grueso de la mena de un imperio y, en sus compartimentos estancos, hélix y munición en grandes cantidades.",
  mercante_armado:
    "Un transporte L con torretas propias. Los comerciantes de las regiones peligrosas lo prefieren porque no depende tanto de la escolta: se defiende solo contra cazas y piratas menores.",
  carguero_colosal:
    "El mayor transporte conocido. Sus bodegas separadas llevan a la vez una montaña de mena, tanques de hélix y pañoles de munición. Es tan lento como valioso: un colosal sin escolta es el sueño de cualquier banda pirata.",

  // ───────────── Logística y reparación ─────────────
  nave_suministro:
    "La despensa de la flota. No lleva carga general: sus tanques guardan hélix y sus pañoles munición de las tres líneas, además de víveres y repuestos. Con ella, una flota aguanta muchos más días lejos de casa.",
  nave_suministro_media:
    "Una nave de suministro de tamaño M con pañoles reforzados. Puede rearmar a un escuadrón entero de destructores y cruceros en plena campaña.",
  nodriza_logistica:
    "Una base de suministro con motores. Lleva hélix, munición y víveres para una flota de línea completa durante semanas. Sin ella, las campañas lejanas son imposibles.",
  cisterna:
    "Un depósito de hélix con alas. Solo lleva combustible, pero mucho: extiende el alcance de cualquier flota o reabastece una luna lejana.",
  nave_taller:
    "Un taller volante. Sus drones sueldan blindaje en plena batalla y devuelven al combate naves que habrían caído. Va en retaguardia y no tiene armas.",
  proyector_escudos:
    "Proyecta su propio escudo sobre las naves de primera línea. Una formación con proyectores aguanta salvas que de otro modo la habrían deshecho.",
  nodriza_reparacion:
    "Hospital y astillero a la vez: repara casco y proyecta escudos sobre toda la flota. Es el objetivo número uno de cualquier comandante enemigo con sentido común.",

  // ───────────── Minería ─────────────
  nave_minera:
    "Una nave pequeña con láseres de extracción y una bodega de mena. Va a asteroides, lunas y planetas sin colonizar y vuelve cargada. Sus torretas espantan cazas; contra algo más serio, necesita escolta.",
  dron_minero:
    "Minero autónomo, barato y sin tripulación. Saca poco, pero se fabrica en cantidad y no se llora cuando cae.",
  barcaza_minera:
    "La minera de tamaño medio: más láseres, más bodega y más tiempo en el yacimiento antes de volver.",
  minero_profundidad:
    "Taladros de largo alcance que llegan a las vetas profundas, donde están el iridio, el xenón y el cristal de plasma.",
  draga_gas:
    "Recoge helio-3 de las atmósferas de los gigantes gaseosos y de los mundos helados. Ideal para alimentar las Plantas de hélix de un imperio en guerra.",
  minero_pesado:
    "Una plataforma minera completa que se instala en órbita del yacimiento. Lenta de llenar, pero su bodega es enorme.",
  nodriza_minera:
    "Una ciudad minera móvil de clase XL, con sus propios drones y refinerías de a bordo. Cuando aparece en un campo de asteroides, el campo dura poco.",

  // ───────────── Otras ─────────────
  sonda:
    "Pequeña, silenciosa y casi siempre perdida. Las sondas cartografían sistemas y espían nidos piratas: sin ellas, se ataca a ciegas.",
  reciclador:
    "Recoge los restos de las batallas y los convierte en ferrita y silicio. Tras un combate grande, una flota de recicladores puede pagar las pérdidas.",
  colonizadora:
    "Lleva colonos, maquinaria y una base prefabricada. Funda una colonia en un planeta habitable o un puesto avanzado en un yacimiento. No vuelve: la nave se desmonta para levantar la base.",
  terraformadora:
    "Una fábrica atmosférica en órbita. Cambia poco a poco el clima de un planeta hasta hacerlo habitable. El trabajo dura semanas y la nave se queda allí hasta terminarlo.",

  // ───────────── Defensas ─────────────
  satelite_solar:
    "Paneles en órbita baja que mandan energía al planeta. No tienen tope, pero cada ataque se lleva unos cuantos: son lo primero que cae.",
  centinela:
    "La torreta más barata del Centro de defensa: un cañón de 40 mm. Sola no hace nada; a cientos, absorbe disparos que irían a defensas más caras.",
  enjambre:
    "Baterías antiaéreas automáticas. Llenan el cielo de metralla contra cazas y derriban misiles y torpedos antes de que lleguen.",
  avispa:
    "Lanzamisiles ligeros de superficie, eficaces contra cazas y fragatas. Gastan misiles del depósito: sin munición, se quedan mirando.",
  bastion:
    "Un emplazamiento de 120 mm blindado. Aguanta bien y castiga a fragatas y destructores que se acercan demasiado.",
  martillo:
    "Artillería de 400 mm en búnker. Sus proyectiles revientan cruceros, pero tarda en recargar y apenas sirve contra cazas.",
  tormenta_acero:
    "La antiaérea pesada: cortinas de fuego que barren escuadrones enteros y frenan las oleadas de misiles.",
  lanza:
    "Un láser ligero de defensa. Sigue bien a los blancos rápidos y gasta celdas de energía en lugar de proyectiles.",
  aurora:
    "Láser de pulso de cadencia alta. Muy eficaz contra fragatas y naves ligeras, y útil como defensa de punto.",
  alabarda:
    "Láser pesado de largo alcance. Empieza a disparar durante la aproximación y castiga a cruceros antes de que lleguen a la órbita.",
  ballesta:
    "Cañón de riel en órbita. Dispara desde muy lejos contra naves medianas y grandes: es lo primero que encuentra una flota atacante.",
  tridente:
    "Riel pesado orbital, capaz de perforar acorazados. Una batería de tridentes hace pagar cara cualquier aproximación.",
  granizo:
    "Salvas de misiles ligeros que saturan las defensas de punto enemigas. Mucho ruido, mucho daño repartido.",
  halcon:
    "Misiles medianos guiados, eficaces contra destructores y cruceros.",
  condor:
    "Misiles pesados en órbita. Largo alcance y cabezas capaces de abrir el casco de una nave de línea.",
  leviatan:
    "Torpedos orbitales. Lentos y fáciles de derribar para una flota con antiaéreas, pero devastadores contra naves grandes.",
  kraken:
    "Torpedos de clase capital. Cada impacto puede partir un acorazado. Es la respuesta de un planeta a los dreadnoughts.",
  relampago:
    "Cañón iónico: desgarra escudos con daño electromagnético y deja indefensas a las naves que vienen detrás.",
  tempestad:
    "Iónico pesado en órbita. Vacía los escudos de naves de línea para que el resto de las defensas haga el trabajo.",
  fragua:
    "Cañón de plasma de superficie. Daño térmico brutal a corta y media distancia.",
  volcan:
    "Plasma pesado: un muro de fuego contra naves medianas y grandes que llegan a la superficie.",
  supernova:
    "El plasma de clase capital. Pocas cosas sobreviven a un impacto directo.",
  abrojo:
    "Minas de contacto en las rutas de aproximación. Estallan una vez, cuando la capa en la que están queda en primera línea, y se reponen tras el combate.",
  egida:
    "Un escudo planetario: absorbe los disparos dirigidos a la órbita y a la superficie mientras aguanta.",
  baluarte:
    "El gran escudo planetario. Aguanta bombardeos enteros y obliga al atacante a traer flotas mucho mayores.",

  // ───────────── Edificios ─────────────
  mina_ferrita:
    "Galerías y excavadoras que sacan ferrita de la corteza. La ferrita es el metal de los cascos, las estructuras y casi todo lo que se construye.",
  mina_silicio:
    "Extrae silicio de cristal, base de la electrónica, los escudos y los sensores. Más cara de ampliar que la de ferrita y más lenta.",
  extractor_helio3:
    "Bombas criogénicas que separan helio-3 del regolito o de la atmósfera. El helio-3 es una materia prima: hay que refinarlo en hélix para que las naves puedan volar.",
  planta_helix:
    "Columnas de fusión que comprimen el helio-3 recién extraído hasta convertirlo en hélix, un combustible estable y denso. Por cada unidad de hélix se gastan 1,25 de helio-3. Sin hélix no despega nada.",
  central_termica:
    "La central más sencilla y fiable. Da la energía que mueve minas, fábricas y astilleros desde el primer día.",
  parque_eolico:
    "Turbinas en la superficie de los mundos con atmósfera. Energía limpia, modesta y sin coste.",
  represa_hidro:
    "Solo en planetas con agua líquida. Mucha energía estable a cambio de una obra cara.",
  banco_baterias:
    "Acumuladores que guardan la energía sobrante. Sostienen el planeta si caen los satélites o se dañan las centrales, y cargan las celdas de láser y plasma.",
  almacen_ferrita: "Depósitos blindados para la ferrita. Si se llenan, la mina deja de rendir.",
  almacen_silicio: "Silos climatizados para el silicio extraído.",
  tanque_helio3: "Tanques criogénicos para el helio-3 en bruto, a la espera de las obras o de la Planta de hélix.",
  fabrica_robots: "Robots de construcción que trabajan día y noche. Cada nivel acelera todas las obras del planeta.",
  laboratorio: "Donde se investiga todo. Cuanto más nivel, más rápidas las investigaciones.",
  hangar: "Hangares para cazas: más nivel, escuadrones más grandes y cazas fabricados antes.",
  astillero_pequeno: "Gradas para fragatas, cargueros, sondas y naves de apoyo.",
  astillero_mediano: "Gradas para destructores, cruceros, recicladores y terraformadoras.",
  astillero_orbital: "Un astillero en órbita para naves de línea y capitales, demasiado grandes para despegar de un planeta.",
  centro_defensa: "Fabrica y repara las defensas del planeta, desde centinelas hasta escudos planetarios.",
  fabrica_municion: "Fabrica proyectiles, misiles y celdas, y repone el depósito de munición del planeta.",
  academia: "Forma oficiales y entrena tripulaciones. Una flota veterana vale el doble que una recién salida del astillero.",
  base_lunar: "Excavaciones bajo la superficie lunar que abren espacio para nuevas instalaciones.",
  dique_lunar: "Atraque para flotas en la luna: reabastece hélix y munición y repara naves.",
  extractor_raros: "Taladros especializados que buscan iridio, xenón y cristal de plasma en los cuerpos que los tienen.",
  refineria: "Convierte recursos y raros en aleaciones y componentes que valen mucho más en el mercado. También desmonta naves y defensas para recuperar materiales.",
  puerto_comercial: "Conecta el planeta con el mercado de su región: compras y ventas al momento y órdenes que se cruzan solas.",
  bunker_ferrita: "Cámaras enterradas: la ferrita que cabe aquí no se la llevan los saqueadores.",
  bunker_silicio: "Silicio a salvo de saqueos y bombardeos para reconstruir tras una derrota.",
  bunker_helio3: "Un depósito criogénico enterrado: el helio-3 guardado sobrevive a cualquier saqueo.",

  // ───────────── Investigaciones ─────────────
  ingenieria_energetica: "Mejores turbinas, conductores y reactores: todas las centrales rinden más.",
  mineria_profunda: "Perforación y separación más eficientes: todas las minas y extractores producen más.",
  automatizacion: "Robots y procesos automáticos que aceleran las obras.",
  quimica: "La base de los combustibles, explosivos y materiales avanzados.",
  ingenieria_estructural: "Cascos más resistentes y estructuras más grandes.",
  electronica: "Ordenadores de tiro, sensores y control de sistemas.",
  propulsion_combustion: "Los motores de las primeras naves. Cada nivel las hace más rápidas.",
  balistica: "Cañones más precisos y proyectiles mejores.",
  coheteria: "Misiles y lanzadores: más alcance, más carga.",
  quimica_municion: "Munición especial: perforante, expansiva, explosiva y más.",
  escudos: "Generadores de escudo para naves y defensas.",
  sensores: "Detecta antes las incursiones y mejora el espionaje y la puntería.",
  terraformacion: "Cambiar el clima de un mundo hasta hacerlo habitable.",
  administracion_imperial: "Gobernar más colonias sin que el imperio se desmorone.",
  materiales_compuestos: "Blindajes ligeros y resistentes para naves medianas.",
  aleaciones_avanzadas: "Los blindajes de las naves de línea y capitales.",
  laseres: "Armas de energía de cadencia alta que siguen bien a los blancos.",
  canones_riel: "Proyectiles acelerados magnéticamente: largo alcance y mucha penetración.",
  torpedos: "Cabezas pesadas contra naves grandes.",
  plasma: "Daño térmico devastador: las armas de las naves de línea.",
  ionica: "Daño electromagnético que vacía escudos.",
  motor_fusion: "Motores de fusión para naves medianas y grandes.",
  impulso_plasma: "El motor de las naves capitales.",
  energia_fusion: "Centrales de fusión: mucha energía para imperios grandes.",
  logistica_flota: "Más puestos de flota y más ataques a la vez.",
  bombardeo_orbital: "Bombas orbitales para atacar planetas.",
  escudos_reactivos: "Escudos que resisten el daño cinético y explosivo.",
  escudos_disipadores: "Escudos que resisten el daño térmico de láser y plasma.",
  escudos_ionicos: "Escudos que aguantan el daño electromagnético.",
  escudos_planetarios: "Escudos que cubren un planeta entero.",
  navegacion_warp: "Viajes más rápidos entre sistemas.",
  salto_hiperespacial: "Saltos entre galaxias.",
  eficiencia_combustible: "Motores que queman menos hélix por viaje.",
  mineria_espacial: "Naves mineras para asteroides, lunas y planetas sin colonizar.",
  laseres_extraccion: "Láseres de extracción más potentes: las mineras sacan más por hora.",
  bodegas_mineras: "Bodegas de mena más grandes: las mineras aguantan más en el yacimiento.",
  comercio: "Rutas, contratos y mercados entre regiones.",
  refinado: "Refinerías más eficientes y nuevas recetas.",
  reprocesado: "Recupera más materiales al desmontar naves y defensas.",
};

/** Historia de una unidad: la suya o la de su clase base (variantes). */
export function loreOf(id: string, base?: string): string | undefined {
  return LORE[id] ?? (base ? LORE[base] : undefined);
}
