import { simulateMany, SHIP_CLASSES, totalCost } from "../../packages/engine/src/index";
const terrain = process.argv[2] ?? "abierto"; const runs = Number(process.argv[3] ?? 200); const which = process.argv[4] ?? "all";
const pil={level:3,stars:0}, com={level:5,stars:0};
type G=Record<string,number>;
const cost=(g:G)=>Object.entries(g).reduce((a,[k,n])=>a+totalCost(SHIP_CLASSES[k]!)*n,0);
const fleet=(name:string,g:G,extra:any={})=>({name,commander:com,doctrine:"asalto" as const,groups:Object.entries(g).filter(([,n])=>n>0).map(([classId,count])=>({classId,count,pilots:pil})),...extra});
const bola:G={dreadnought:4,titan:1,acorazado:4};
const C=cost(bola);
const scale=(gs:G[])=>{const k=C/gs.reduce((a,g)=>a+cost(g),0);return gs.map(g=>Object.fromEntries(Object.entries(g).map(([a,b])=>[a,Math.max(1,Math.round(b*k))])))};
const [mixA]=scale([{acorazado:2,crucero_batalla:2,crucero_pesado:3,crucero:3,destructor:6,destructor_daga:4,fragata_escolta:6,fragata:6,caza_bombardero:60,interceptor:30}]);
const [mixE]=scale([{acorazado:2,crucero_batalla:2,crucero_pesado:3,crucero:3,destructor:4,destructor_daga:4,destructor_bruma:3,fragata_escolta:6,fragata_faro:4,fragata_cerrojo:3,caza_bombardero:60,interceptor:30}]);
const tf=scale([
 {interceptor:30,caza_bombardero:60,fragata_escolta:6,fragata_faro:4},
 {destructor:4,destructor_daga:4,destructor_bruma:3,crucero:3,fragata_cerrojo:3},
 {acorazado:2,crucero_batalla:2,crucero_pesado:3,nave_taller:1}]);
const sides:Record<string,any>={
 bola:{name:"bola",fleets:[fleet("bola",bola)]},
 mixta:{name:"mixta",fleets:[fleet("mixta",mixA!)]},
 mixtaEW:{name:"mixtaEW",fleets:[fleet("mixtaEW",mixE!,{fireOrder:"concentrado"})]},
 fuerza3:{name:"fuerza3",fleets:[fleet("F1",tf[0]!,{stance:"proteger",protects:2,fireOrder:"cazar_escoltas"}),fleet("F2",tf[1]!,{fireOrder:"concentrado"}),fleet("F3",tf[2]!,{fireOrder:"concentrado",flagship:"acorazado"})]},
};
if (process.argv[5]==="cost") for (const [k,v] of Object.entries(sides)) console.log(k, v.fleets.reduce((a:number,f:any)=>a+f.groups.reduce((b:number,g:any)=>b+totalCost(SHIP_CLASSES[g.classId]!)*g.count,0),0));
for (const k of ["mixta","mixtaEW","fuerza3"]) {
  if (which!=="all" && which!==k) continue;
  const a=simulateMany({attacker:sides[k],defender:sides.bola,terrainId:terrain,noQuarter:true} as any,runs);
  const d=simulateMany({attacker:sides.bola,defender:sides[k],terrainId:terrain,noQuarter:true} as any,runs);
  console.log(`${terrain} ${k}: ataca gana ${(a.attackerWins*100).toFixed(0)}% (emp ${(a.draws*100).toFixed(0)}) · defiende gana ${(d.defenderWins*100).toFixed(0)}% (emp ${(d.draws*100).toFixed(0)})`);
}
