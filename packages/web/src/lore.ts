/**
 * Historia de cada nave, defensa, edificio e investigación: lo que se lee en su
 * ficha. Texto provisional hasta que se cierre la ambientación del juego.
 */
export const LORE: Record<string, string> = {
  // ───────────── Naves militares ─────────────
  caza_ligero:
    "El caballo de batalla de todas las flotas desde la primera expansión. Un piloto, un reactor de combustión y cuatro cañones de 20 mm: no aguanta un impacto serio, pero en escuadrones de diez satura a cualquier nave que no lleve armas S. Los veteranos dicen que un caza ligero se paga solo si se lleva por delante un carguero.",
  interceptor:
    "Diseñado para cazar cazas. Su motor sobredimensionado y su ordenador de tiro le permiten encadenar ráfagas contra blancos pequeños y rápidos, y alcanzar a los cargueros que intentan huir. Es frágil: frente a una fragata bien armada dura poco.",
  caza_bombardero:
    "Un caza con panza de bombardero. Lleva menos cañones que un caza ligero, pero sus cargas pesadas abren cascos de fragatas y castigan defensas ligeras. Necesita cobertura: sin escolta, los cañones rotativos y los láseres de pulso lo derriban antes de soltar la carga.",
  fragata:
    "La nave más pequeña con tripulación de verdad. Un cañón principal de 120 mm, baterías ligeras y un par de lanzamisiles la convierten en la navaja suiza de las flotas jóvenes: lo bastante dura para escoltar convoyes y lo bastante barata para perder alguna.",
  fragata_escolta:
    "Una fragata reconvertida para proteger a otras naves. Cambia potencia de fuego por armas S (ocho cañones de 20 mm y micromisiles) y sensores, y se pega a cargueros y mineras para quitarles de encima cazas y misiles.",
  destructor:
    "Nació para acabar con los enjambres de cazas. Doce cañones rotativos, cuatro láseres medios y misiles ligeros hacen de cada destructor un paraguas para la flota. Contra cruceros se queda corto: su blindaje está pensado para metralla, no para artillería.",
  crucero:
    "El núcleo de una flota seria. Láseres pesados de largo alcance, una batería de 120 mm, misiles y veinte cañones rotativos: dispara a todo y aguanta casi todo. Es caro y lento de construir, y cada uno perdido se nota durante semanas.",
  crucero_pesado:
    "Un crucero con cañones de riel de largo alcance. Empieza a disparar antes que nadie y castiga cruceros y naves grandes desde una distancia a la que pocos responden. Sus versiones especializadas cambian cañones por blindaje o por motores.",
  crucero_batalla:
    "Más rápido que un acorazado y mejor armado que un crucero. Persigue, alcanza y destroza. Su punto flaco es el blindaje: si lo atrapan en una pelea larga, pierde contra naves de línea más pesadas.",
  acorazado:
    "Una montaña de blindaje con cañones de plasma. Ocho piezas pesadas hunden cualquier cosa de su tamaño y cuarenta cañones rotativos mantienen lejos a los cazas. Lento, carísimo y casi imposible de abatir sin torpedos o artillería pesada.",
  bombardero_linea:
    "Una nave de línea hecha para atacar planetas. Bajo su casco lleva bombas orbitales que pulverizan búnkeres, cañones y escudos de superficie. Contra flotas es un estorbo: hay que escoltarlo hasta la órbita.",
  dreadnought:
    "El primer casco XL que salió de un astillero orbital. Su artillería pesada dispara proyectiles del tamaño de un carguero y su blindaje aguanta salvas enteras. Cuando un dreadnought entra en un sistema, los piratas cambian de rumbo.",
  portanaves:
    "Una base volante. Lanza oleadas de cazas propios, lleva su taller, sus pañoles y su hélix, y coordina a toda la flota desde el centro de la formación. Su armamento directo es modesto: su fuerza está en lo que lleva dentro.",
  titan:
    "La nave más grande que se puede construir. Lanzas de plasma capaces de partir un acorazado, decenas de cañones pesados y ochenta cañones rotativos. Hacerlo cuesta lo que una colonia entera y tarda meses: perderlo es una derrota que se recuerda.",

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
    "Un pañol volante: solo lleva munición de las tres líneas (proyectiles, misiles y celdas) para rearmar a la flota lejos de casa. Ni mena ni combustible: para el hélix está la cisterna.",
  cisterna_ligera:
    "Un tanque de hélix con motores. La cisterna más pequeña: acompaña a patrullas y escuadrones para que lleguen más lejos y puedan volver.",
  nave_suministro_media:
    "Una nave de munición de tamaño M con pañoles reforzados. Puede rearmar a un escuadrón entero de destructores y cruceros en plena campaña.",
  nodriza_logistica:
    "Una base de suministro con motores: la primera nave que lleva a la vez munición y hélix, en pañoles y tanques separados. Mantiene viva a una flota de línea en una campaña lejana.",
  nave_arsenal:
    "Un arsenal L: pañoles blindados de proa a popa con munición para una gran flota. Lenta y valiosa; los piratas saben que hundirla deja a una flota entera sin balas.",
  cisterna_pesada:
    "Una cisterna L, casi un depósito orbital con motores. Lleva el hélix que quema una flota de línea durante toda una campaña.",
  nodriza_flota:
    "La base volante de una flota de capitales. Pañoles y tanques del tamaño de un astillero: munición de las tres líneas y hélix para semanas. Lleva cañones rotativos y láseres de pulso para no ser presa fácil de los cazas.",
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
    "Lleva colonos, maquinaria y una base prefabricada. Funda una colonia en un planeta habitable u ocupa una luna. No vuelve: la nave se desmonta para levantar la base.",
  nave_avanzada:
    "Una nave pequeña cargada de módulos: perforadoras, antenas y un muelle desplegable. Monta un puesto avanzado en un asteroide, una luna ajena o un planeta inhóspito. No vuelve: se desmonta para levantar el puesto.",
  terraformadora:
    "Una fábrica atmosférica en órbita. Cambia poco a poco el clima de un planeta hasta hacerlo habitable. El trabajo dura semanas y la nave se queda allí hasta terminarlo.",

  // ───────────── Defensas ─────────────
  satelite_solar:
    "Paneles en órbita baja que mandan energía al planeta. No tienen tope, pero cada ataque se lleva unos cuantos: son lo primero que cae.",
  centinela:
    "La torreta más barata del Centro de defensa: un cañón de 40 mm. Sola no hace nada; a cientos, absorbe disparos que irían a defensas más caras.",
  enjambre:
    "Cañones rotativos automáticos (armas S). Llenan el cielo de metralla contra cazas y derriban misiles y torpedos antes de que lleguen.",
  avispa:
    "Lanzamisiles ligeros de superficie, eficaces contra cazas y fragatas. Gastan misiles del depósito: sin munición, se quedan mirando.",
  bastion:
    "Un emplazamiento de 120 mm blindado. Aguanta bien y castiga a fragatas y destructores que se acercan demasiado.",
  martillo:
    "Artillería de 400 mm en búnker. Sus proyectiles revientan cruceros, pero tarda en recargar y apenas sirve contra cazas.",
  tormenta_acero:
    "Cañones rotativos pesados de 40 mm: cortinas de fuego que barren escuadrones enteros y frenan las oleadas de misiles.",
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
    "Torpedos orbitales. Lentos y fáciles de derribar para una flota con cañones rotativos, pero devastadores contra naves grandes.",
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
    "Una central blindada donde se apilan las baterías. Cada nivel sube el tope. Sostiene el planeta si caen los satélites o se dañan las centrales. (Las celdas de munición las carga el Cargador de celdas, no las baterías.)",
  planta_baterias:
    "Una cadena de montaje que convierte la energía sobrante en baterías: 25 de energía y 4 de silicio cada una. Tú decides a qué ritmo trabaja; sin energía sobrante, se para.",
  deposito_helix:
    "Tanques enterrados y blindados para el hélix refinado. Sin depósito el planeta guarda poco combustible y la planta se detiene en cuanto se llena.",
  almacen_ferrita: "Depósitos blindados para la ferrita. Si se llenan, la mina deja de rendir.",
  almacen_silicio: "Silos climatizados para el silicio extraído.",
  tanque_helio3: "Tanques criogénicos para el helio-3 en bruto, a la espera de las obras o de la Planta de hélix.",
  fabrica_robots: "Robots de construcción que trabajan día y noche. Cada nivel acelera todas las obras del planeta.",
  laboratorio: "Donde se investiga todo. Cuanto más nivel, más rápidas las investigaciones.",
  hangar: "Hangares para cazas: más nivel, cazas fabricados antes.",
  astillero_pequeno: "Gradas para fragatas, cargueros, sondas y naves de apoyo.",
  astillero_mediano: "Gradas para destructores, cruceros, recicladores y terraformadoras.",
  astillero_orbital: "Un astillero en órbita para naves de línea y capitales, demasiado grandes para despegar de un planeta.",
  centro_defensa: "Fabrica y repara las defensas del planeta, desde centinelas hasta escudos planetarios.",
  fabrica_municion: "El Arsenal fabrica proyectiles, misiles y celdas, y repone el depósito de munición del planeta. La munición especial pide bienes intermedios.",
  academia: "Forma oficiales y entrena tripulaciones. Una flota veterana vale el doble que una recién salida del astillero.",
  centro_colonial: "El primer edificio de una colonia: gobierno, viviendas y un puerto de carga con sus propios cargueros.",
  centro_avanzada: "Módulos presurizados y un muelle de carga: desde aquí se levanta el puesto y salen los cargueros hacia casa.",
  base_lunar: "Excavaciones bajo la superficie lunar que abren espacio para nuevas instalaciones.",
  dique_lunar: "Atraque para flotas en la luna: reabastece hélix y munición y repara naves.",
  dique_reparacion: "Gradas cubiertas con grúas y drones soldadores. Entran naves con el casco abierto y salen listas para volar; las que ya no valen la pena se cortan en piezas y se aprovecha el metal.",
  antena_espacio: "Platos gigantes orientados al vacío: escuchan los motores de las flotas mucho antes de que lleguen a tus mundos.",
  muelle_atraque: "Pasarelas y amarres en órbita del puesto: tus flotas pueden quedarse aquí y salir en convoyes hacia la capital.",
  extractor_raros: "Taladros especializados que buscan iridio, xenón y cristal de plasma en los cuerpos que los tienen.",
  refineria: "Química de combustible: convierte en hélix el helio-3 guardado en los tanques. También desmonta defensas para recuperar recursos.",
  fundicion: "Hornos de arco que funden la mena en lingotes y mezclan ferrita y silicio en aleación bruta. Aquí empieza toda la industria.",
  laminadora: "Trenes de rodillos que convierten la aleación bruta y los lingotes de titanio en aleaciones y placas de blindaje.",
  planta_electromagnetica: "Molinos, prensas magnéticas y litografía: polvo de neodimio, imanes, circuitos básicos y celdas brutas.",
  fabrica_componentes: "Salas limpias donde se montan los componentes electrónicos con circuitos y una pizca de xenón o iridio.",
  puerto_comercial: "Conecta el planeta con el mercado de su región: compras y ventas al momento y órdenes que se cruzan solas.",
  bunker_ferrita: "Cámaras enterradas: la ferrita que cabe aquí no se la llevan los saqueadores.",
  bunker_silicio: "Silicio a salvo de saqueos y bombardeos para reconstruir tras una derrota.",
  bunker_helio3: "Un depósito criogénico enterrado: el helio-3 guardado sobrevive a cualquier saqueo.",
  almacen_menas: "Silos de mena sin refinar: cobre, titanita, neodimio y los raros. Comparten casilla con los otros almacenes de bienes del complejo.",
  almacen_intermedios: "Naves de paso de la cadena: lingotes, aleación bruta, polvo de neodimio, circuitos y celdas brutas esperan aquí a la etapa siguiente.",
  almacen_refinados: "Naves climatizadas para lo que ya está acabado: aleaciones, placas, componentes e imanes listos para los astilleros.",
  cargador_celdas: "Bancos de condensadores junto al Arsenal que cargan las celdas de los láseres, el plasma y las armas iónicas con la energía que le sobra a la red, sin tocar las baterías.",
  boveda: "Una cámara excavada bajo la corteza, con puertas de blindaje pesado. Lo que guardas en ella no lo encuentra ningún saqueador, y su armería aparta munición que solo usan las defensas.",
  alto_mando: "El corazón político y militar del imperio: salas de mapas, enlaces cifrados con cada colonia y el estado mayor que coordina la expansión. Cuanto más grande, más mundos gobiernas sin perder el control.",
  astillero_capital: "Gradas orbitales kilométricas, ancladas sobre la capital, donde se ensamblan los dreadnoughts, portanaves y titanes. Ninguna colonia tiene la industria ni la seguridad para algo así.",
  extractor_menas: "Una perforadora de corteza profunda que solo rinde en los biomas ricos en metal: saca titanita, cobre o neodimio, poco a poco, sin depender de los cúmulos de asteroides.",

  // ───────────── Investigaciones ─────────────
  ingenieria_energetica: "Mejores turbinas, conductores y reactores: todas las centrales rinden más.",
  mineria_profunda: "Perforación y separación más eficientes: todas las minas y extractores producen más.",
  automatizacion: "Robots y procesos automáticos que aceleran las obras.",
  quimica: "La base de los combustibles, explosivos y materiales avanzados.",
  ingenieria_estructural: "Cascos más resistentes y estructuras más grandes.",
  electronica: "Ordenadores de tiro, sensores y control de sistemas. También circuitos, imanes y componentes en la industria.",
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
  logistica_flota: "Doctrina para mover flotas grandes lejos de casa; abre Estado mayor.",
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
  refinado: "Hornos, prensas y química más eficientes: abre la industria, produce más y pierde menos en cada etapa.",
  reprocesado: "Recupera más materiales al desmontar naves y defensas.",
  metalurgia: "Hornos más limpios y aleaciones mejor medidas: menos merma en la Fundición y la Laminadora, y la Sobrecarga industrial.",
  nano_fabricacion: "Ensambladores moleculares que se saltan una etapa de la cadena, a cambio de mucha energía y créditos.",
};

/** Historia de una unidad: la suya o la de su clase base (variantes). */
export function loreOf(id: string, base?: string): string | undefined {
  return LORE[id] ?? (base ? LORE[base] : undefined);
}
