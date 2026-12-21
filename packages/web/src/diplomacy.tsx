/**
 * Diplomacia: las civilizaciones vecinas, su actitud hacia ti, la guerra y la
 * paz, pactos, regalos y trueques de recursos por hora.
 */
import { useMemo, useState } from "react";
import {
  DIPLO, DIPLO_STATUS, EMBASSY, EMBASSY_MILESTONES, NPC_WORLD_KINDS, PACTS, RARITY, RESOURCES, TEMPERS, BARTER,
  acceptOffer, cancelPact, civBorder, civIntent, civWorlds, seenCiv, createDeal, dealLimits, dealRate, dealVolumeCap, declareWar, diploStatus,
  diplomacyOf, embassyLevel, giftLock, pactLock, peaceTerms, proposePeace, rejectOffer, removeDeal, sendGift, setDealActive, setDealVolume,
  signPact, sysGap, tradeRate, npcWarsOf,
  type Civ, type GameState, type NpcWorld, type PactKind, type Planet, type ResourceId, type TradeDeal,
  seenWorld,
} from "@nova/engine";
import { AdaptNote, PowerTag } from "./galaxy/power-tag";
import { useGoTo, type Act } from "./common";
import { clock, num } from "./format";
import { ResIcon } from "./res";
import { MissionComposer, type Plan } from "./military";
import { Hero, Pips, Tile, sv, type UniverseNav } from "./universe";

const RES_NAME: Record<ResourceId, string> = { ferrita: "Ferrita", silicio: "Silicio", helio3: "Helio-3" };
const coords = (c: { galaxy: number; system: number; position?: number }) => `[${c.galaxy}:${c.system}${c.position ? `:${c.position}` : ""}]`;
const pct = (k: number) => `${k >= 1 ? "+" : "−"}${Math.abs(Math.round((k - 1) * 100))} %`;

const ICON = sv(<><path d="M3 12l4-4 4 3 3-3 4 2 3 4-6 5-3-2-3 2z" /><path d="M7 8l-3-1M17 9l3-1M10 14l2 2M13 13l2 2" /></>);

function AttitudeBar({ v }: { v: number }) {
  const x = Math.max(-100, Math.min(100, v));
  const left = x < 0 ? 50 + x / 2 : 50;
  const width = Math.abs(x) / 2;
  return (
    <div className="dp-att" title={`Actitud ${Math.round(x)}`}>
      <span className={`dp-att-fill ${x < 0 ? "neg" : "pos"}`} style={{ left: `${left}%`, width: `${width}%` }} />
      <i className="dp-att-mid" />
    </div>
  );
}

function StatusChip({ c }: { c: Civ }) {
  const s = DIPLO_STATUS[diploStatus(c)];
  return <span className={`chip dp-st t-${s.tone}`}>{s.name}</span>;
}

/** Trueque: qué das y qué recibes, con la tasa del momento desglosada. */
function RatePreview({ game, civ, give, get, perH, since }: { game: GameState; civ: Civ; give: ResourceId; get: ResourceId; perH: number; since?: number }) {
  const r = tradeRate(game, civ, give, get, since);
  return (
    <div className="dp-rate">
      <div className="dp-flow">
        <span className="dp-out"><ResIcon r={give} /> −{num(perH)}/h</span>
        <span className="dp-arrow">⇄</span>
        <span className="dp-in"><ResIcon r={get} /> +{num(Math.round(perH * r.rate))}/h</span>
      </div>
      <div className="dp-parts small">
        {r.parts.map((p) => <span key={p.label} className={`chip ${p.label === "Rareza" ? "" : p.k >= 1 ? "good-chip" : "dp-minus"}`}>{p.label} {p.label === "Rareza" ? `×${p.k.toFixed(2)}` : pct(p.k)}</span>)}
      </div>
    </div>
  );
}

export function DiplomacyView({ game, planet, act, nav }: { game: GameState; planet: Planet; act: Act; nav: UniverseNav }) {
  const d = diplomacyOf(game);
  const lvl = embassyLevel(game);
  const goTo = useGoTo();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [openCiv, setOpenCiv] = useState<string | null>(null);
  const civs = useMemo(() => [...d.civs].sort((a, b) => Number(!!a.gone) - Number(!!b.gone) || Number(!!b.war) - Number(!!a.war) || civBorder(game, a) - civBorder(game, b)), [d.civs, game.now]);
  const lim = dealLimits(game);
  const wars = d.civs.filter((c) => c.war).length;
  const offers = d.civs.filter((c) => c.offer && !c.gone);
  const intel = lvl >= EMBASSY.intelLevel;
  const settlements = game.planets.filter((p) => (p.kind ?? "planeta") === "planeta");

  return (
    <>
      <Hero title="Diplomacia" icon={ICON}
        sub="Las civilizaciones vecinas crecen, fundan mundos, comercian y hacen la guerra por su cuenta. Cada una tiene su carácter: unas te piden comerciar, otras quieren tus sistemas.">
        <Tile k="Embajada" v={lvl > 0 ? `Nivel ${lvl}` : "Sin construir"} s={lvl > 0 ? `comisión ${Math.round(EMBASSY.fee(lvl) * 100)} %` : "abre la diplomacia"} tone={lvl > 0 ? "good" : "warn"} />
        <Tile k="Trueques activos" v={`${lim.active} / ${lim.max}`} s={lvl > 0 ? `hasta ${num(dealVolumeCap(game))}/h cada uno` : undefined} />
        <Tile k="Civilizaciones" v={d.civs.filter((c) => !c.gone).length} s={`${game.world?.worlds.length ?? 0} mundos`} />
        <Tile k="Guerras" v={wars} tone={wars > 0 ? "bad" : undefined} s={wars > 0 ? "te atacarán" : "en paz"} />
      </Hero>

      {lvl === 0 && (
        <section className="panel dp-lock">
          <b>Construye una Embajada</b>
          <div className="small">Sin embajadores solo puedes verlas y atacarlas. Con la Embajada negocias: guerra y paz, regalos, pactos y trueques de recursos por hora.</div>
          {goTo && <button className="btn small pri" onClick={() => goTo("edificio", "embajada")}>Ir a la Embajada</button>}
        </section>
      )}

      {offers.length > 0 && (
        <section className="panel">
          <div className="lbl">Propuestas</div>
          <div className="dp-offers">
            {offers.map((c) => <OfferCard key={c.id} game={game} civ={c} act={act} planets={settlements} home={planet} />)}
          </div>
        </section>
      )}

      <section className="panel">
        <div className="card-head">
          <div>
            <div className="lbl">Civilizaciones</div>
            <div className="small muted">Pulsa una para ver sus mundos, su historia y qué puedes hacer con ella.</div>
          </div>
        </div>
        <div className="dp-civs">
          {civs.map((c) => (
            <CivCard key={c.id} game={game} civ={c} intel={intel} open={openCiv === c.id} onToggle={() => setOpenCiv(openCiv === c.id ? null : c.id)}
              act={act} onPlan={setPlan} nav={nav} planet={planet} />
          ))}
        </div>
      </section>

      {(d.npcWars ?? []).length > 0 && (
        <section className="panel">
          <div className="lbl">Guerras entre civilizaciones</div>
          <div className="small muted">Se atacan los mundos y los pequeños cambian de manos. Las batallas cerca de ti salen en Sucesos: puedes ayudar a un bando (te lo agradecerá; el otro, no).</div>
          <div className="dp-npcwars">
            {(d.npcWars ?? []).map((x) => {
              const a = d.civs.find((c) => c.id === x.a);
              const b = d.civs.find((c) => c.id === x.b);
              return (
                <div key={`${x.a}-${x.b}`} className="dp-npcwar">
                  <b>{a?.name}</b> <span className="dp-arrow">⚔</span> <b>{b?.name}</b>
                  <div className="small muted">Desde {clock(x.since)} · {x.battles} batalla{x.battles === 1 ? "" : "s"}{x.conquests ? ` · ${x.conquests} mundo${x.conquests === 1 ? "" : "s"} conquistado${x.conquests === 1 ? "" : "s"}` : ""}</div>
                </div>
              );
            })}
          </div>
          <button className="btn small ghost" onClick={() => nav.toTab("sucesos")}>Ver Sucesos</button>
        </section>
      )}

      <TradePanel game={game} act={act} planets={settlements} home={planet} />

      <section className="panel">
        <div className="lbl">Embajada por niveles</div>
        <ul className="dp-miles small">
          {EMBASSY_MILESTONES.map((m) => <li key={m.level} className={lvl >= m.level ? "on" : ""}><b>Nivel {m.level}</b> · {m.text}</li>)}
        </ul>
        <div className="small muted">
          Trueques a la vez: 1 + nivel/2. Volumen por trueque: {num(EMBASSY.volume(1) * game.speed)}/h en el nivel 1, {num(EMBASSY.volume(5) * game.speed)}/h en el 5. Comisión: 20 % − 2 % por nivel (mínimo 4 %; 0 con una alianza).
        </div>
      </section>

      {plan && <MissionComposer key={JSON.stringify(plan)} game={game} planet={planet} plan={plan} act={act} onClose={() => setPlan(null)} />}
    </>
  );
}

function OfferCard({ game, civ, act, planets, home }: { game: GameState; civ: Civ; act: Act; planets: Planet[]; home: Planet }) {
  const o = civ.offer!;
  const [pid, setPid] = useState((home.kind ?? "planeta") === "planeta" ? home.id : planets[0]?.id ?? home.id);
  return (
    <div className={`dp-offer ${o.kind}`}>
      <div className="dp-offer-head"><b>{civ.name}</b> <StatusChip c={civ} /></div>
      {o.kind === "paz" ? (
        <div className="small">Están cansados de la guerra y te piden la paz. Firmarla da una tregua: no te atacarán en un tiempo.</div>
      ) : (
        <>
          <div className="small">Les falta {RES_NAME[o.give!].toLowerCase()} y les sobra {RES_NAME[o.get!].toLowerCase()}: te proponen un trueque por hora.</div>
          <RatePreview game={game} civ={civ} give={o.give!} get={o.get!} perH={Math.min(o.perH ?? 0, dealVolumeCap(game, civ))} />
          <label className="field small"><span>Desde</span>
            <select className="sel" value={pid} onChange={(e) => setPid(e.target.value)}>
              {planets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        </>
      )}
      <div className="small muted">Caduca {clock(o.expiresAt)}</div>
      <div className="row nomt">
        <button className="btn small pri" onClick={() => act((g, now) => acceptOffer(g, civ.id, pid, now))}>Aceptar</button>
        <button className="btn small ghost" onClick={() => act((g, now) => rejectOffer(g, civ.id, now))}>Rechazar</button>
      </div>
    </div>
  );
}

function CivCard({ game, civ, intel, open, onToggle, act, onPlan, nav, planet }: {
  game: GameState; civ: Civ; intel: boolean; open: boolean; onToggle: () => void; act: Act; onPlan: (p: Plan) => void; nav: UniverseNav; planet: Planet;
}) {
  const worlds = civWorlds(game, civ);
  const T = TEMPERS[civ.temper];
  const lvl = embassyLevel(game);
  const border = civBorder(game, civ);
  const [sure, setSure] = useState(false);
  const terms = civ.war ? peaceTerms(game, civ) : null;
  const gift = giftLock(game, civ);
  return (
    <div className={`dp-civ t-${civ.temper} ${civ.war ? "war" : ""} ${civ.gone ? "gone" : ""} ${open ? "open" : ""}`}>
      <button className="dp-civ-head" onClick={onToggle}>
        <span className="uv-group-badge">{civ.name.split(" ").filter((x) => x.length > 2).slice(0, 2).map((x) => x[0]).join("")}</span>
        <div className="dp-civ-name">
          <b>{civ.name}</b>
          <div className="small muted">{T.name} · {worlds.length} mundo{worlds.length === 1 ? "" : "s"}{Number.isFinite(border) ? ` · a ${border} sist.` : ""}</div>
        </div>
        <StatusChip c={civ} />
      </button>
      <AttitudeBar v={civ.attitude} />
      <div className="small dp-line">
        <span>Actitud <b className="mono">{Math.round(civ.attitude)}</b></span>
        {civ.pact && <span className="chip good-chip">{PACTS[civ.pact].name}</span>}
        {civ.truceUntil && civ.truceUntil > game.now && <span className="chip">Tregua hasta {clock(civ.truceUntil)}</span>}
        {civ.newUntil && civ.newUntil > game.now && <span className="chip good-chip">Recién llegada</span>}
        {npcWarsOf(game, civ).map((x) => {
          const other = diplomacyOf(game).civs.find((o) => o.id === (x.a === civ.id ? x.b : x.a));
          return <span key={`${x.a}-${x.b}`} className="chip dp-st t-bad">En guerra con {other?.name ?? "?"}</span>;
        })}
        {lvl > 0 && civ.needs && civ.surplus && <span className="chip">Les falta {RES_NAME[civ.needs].toLowerCase()} · les sobra {RES_NAME[civ.surplus].toLowerCase()}</span>}
      </div>
      {intel && !civ.gone && (
        <div className="small dp-intel">
          <PowerTag p={seenCiv(game, civ)} />
          <div>🛰 {civIntent(game, civ)}</div>
          <AdaptNote mem={civ.adapt} tier={Math.min(5, Math.max(1, ...civWorlds(game, civ).map((w) => w.level)))} />
        </div>
      )}
      {civ.war && <div className="small danger-note">En guerra desde {clock(civ.war.since)}{civ.war.by === "ellos" ? " (te la declararon)" : " (la declaraste tú)"} · ataques: {civ.war.attacks} · cansancio {Math.round(civ.war.weariness)} %</div>}

      {open && (
        <div className="dp-civ-body">
          <div className="small muted">{T.text}</div>
          {!civ.gone && (
            <div className="dp-actions">
              {civ.war ? (
                <>
                  <button className="btn small pri" disabled={lvl < 1} onClick={() => act((g, now) => proposePeace(g, civ.id, false, now))}>
                    Proponer la paz {terms && terms.score >= terms.need ? "(la aceptarán)" : ""}
                  </button>
                  {terms && terms.tribute > 0 && (
                    <button className="btn small" disabled={lvl < 1 || game.credits < terms.tribute} onClick={() => act((g, now) => proposePeace(g, civ.id, true, now))}>
                      Paz con tributo ({num(terms.tribute)} créditos)
                    </button>
                  )}
                </>
              ) : sure ? (
                <>
                  <button className="btn small danger" onClick={() => { setSure(false); act((g, now) => declareWar(g, civ.id, now)); }}>Sí, declarar la guerra</button>
                  <button className="btn small ghost" onClick={() => setSure(false)}>No</button>
                </>
              ) : (
                <button className="btn small danger" onClick={() => setSure(true)}>Declarar la guerra</button>
              )}
              <button className="btn small" disabled={!!gift} title={gift ?? ""} onClick={() => act((g, now) => sendGift(g, civ.id, now))}>Regalo ({num(DIPLO.giftCredits)} créditos)</button>
              {(Object.keys(PACTS) as PactKind[]).map((k) => {
                if (civ.pact === k) return <button key={k} className="btn small ghost" onClick={() => act((g, now) => cancelPact(g, civ.id, now))}>Dejar {PACTS[k].name.toLowerCase()}</button>;
                const lock = pactLock(game, civ, k);
                return <button key={k} className="btn small" disabled={!!lock} title={lock ?? PACTS[k].text} onClick={() => act((g, now) => signPact(g, civ.id, k, now))}>{PACTS[k].name}{lock ? ` · ${lock}` : ""}</button>;
              })}
            </div>
          )}
          {worlds.length > 0 && (
            <div className="dp-worlds">
              {[...worlds].sort((a, b) => sysGap(a.coords, planet.coords) - sysGap(b.coords, planet.coords)).map((w) => (
                <WorldRow key={w.id} game={game} w={w} planet={planet} onPlan={onPlan} nav={nav} />
              ))}
            </div>
          )}
          {civ.history.length > 0 && (
            <ul className="dp-history small">
              {[...civ.history].reverse().slice(0, 6).map((h, i) => <li key={i} className={`t-${h.tone}`}><span className="muted">{clock(h.at)}</span> {h.text}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function WorldRow({ game, w, planet, onPlan, nav }: { game: GameState; w: NpcWorld; planet: Planet; onPlan: (p: Plan) => void; nav: UniverseNav }) {
  const sacked = w.raidedUntil && w.raidedUntil > game.now;
  return (
    <div className={`dp-world ${sacked ? "sacked" : ""}`}>
      <span className={`uv-globe k-${w.kind}`} />
      <div className="dp-world-name">
        <b>{w.name}</b> <span className="mono small">{coords(w.coords)}</span>
        <div className="small muted">{NPC_WORLD_KINDS[w.kind].name} · a {sysGap(planet.coords, w.coords)} sist.{sacked ? " · saqueado" : ""}</div>
        <PowerTag p={seenWorld(game, w)} />
      </div>
      <Pips n={w.level} />
      <div className="dp-world-btns">
        <button className="btn small danger" onClick={() => onPlan({ kind: "ataque", target: { type: "mundo", worldId: w.id } })}>Atacar</button>
        <button className="btn small" onClick={() => onPlan({ kind: "espionaje", target: { type: "mundo", worldId: w.id } })}>Espiar</button>
        <button className="btn small ghost" onClick={() => nav.toGalaxy(w.coords)}>Galaxia</button>
      </div>
    </div>
  );
}

function TradePanel({ game, act, planets, home }: { game: GameState; act: Act; planets: Planet[]; home: Planet }) {
  const d = diplomacyOf(game);
  const lvl = embassyLevel(game);
  const partners = d.civs.filter((c) => !c.gone && !c.war && c.attitude >= DIPLO.tradeMin);
  const [civId, setCivId] = useState(partners[0]?.id ?? "");
  const [pid, setPid] = useState((home.kind ?? "planeta") === "planeta" ? home.id : planets[0]?.id ?? home.id);
  const [give, setGive] = useState<ResourceId>("ferrita");
  const [get, setGet] = useState<ResourceId>("silicio");
  const civ = d.civs.find((c) => c.id === civId) ?? partners[0];
  const cap = dealVolumeCap(game, civ);
  const [perH, setPerH] = useState(Math.round(cap / 2));
  const v = Math.max(1, Math.min(cap, perH));
  return (
    <section className="panel">
      <div className="lbl">Trueque</div>
      <div className="small muted">
        Das un recurso cada hora y recibes otro, sin naves: lo mueven sus cargueros. El cambio sale de la rareza de extracción (helio-3 ×{RARITY.helio3}, silicio ×{RARITY.silicio},
        ferrita ×{RARITY.ferrita}), de lo que les falta o les sobra ahora (±{Math.round(BARTER.needBonus * 100)} %), de su actitud, de la confianza (+{Math.round(BARTER.trustPerDay * 100)} % por día
        sin cortar, hasta +{Math.round(BARTER.trustMax * 100)} %) y de la comisión. Enciéndelo y apágalo cuando quieras, sin penalización: apagarlo solo reinicia la confianza.
      </div>

      {d.deals.length > 0 && (
        <div className="dp-deals">
          {d.deals.map((x) => <DealRow key={x.id} game={game} deal={x} act={act} />)}
        </div>
      )}

      {lvl > 0 && civ ? (
        <div className="dp-new">
          <div className="lbl">Nuevo trueque</div>
          <div className="dp-form">
            <label className="field small"><span>Con</span>
              <select className="sel" value={civ.id} onChange={(e) => setCivId(e.target.value)}>
                {partners.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="field small"><span>Desde</span>
              <select className="sel" value={pid} onChange={(e) => setPid(e.target.value)}>
                {planets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label className="field small"><span>Das</span>
              <select className="sel" value={give} onChange={(e) => { const r = e.target.value as ResourceId; setGive(r); if (r === get) setGet(RESOURCES.find((x) => x !== r)!); }}>
                {RESOURCES.map((r) => <option key={r} value={r}>{RES_NAME[r]}</option>)}
              </select>
            </label>
            <label className="field small"><span>Recibes</span>
              <select className="sel" value={get} onChange={(e) => setGet(e.target.value as ResourceId)}>
                {RESOURCES.filter((r) => r !== give).map((r) => <option key={r} value={r}>{RES_NAME[r]}</option>)}
              </select>
            </label>
          </div>
          <label className="field small"><span>Das por hora: <b className="mono">{num(v)}</b> (máx. {num(cap)})</span>
            <input type="range" min={1} max={Math.max(1, cap)} value={v} onChange={(e) => setPerH(Number(e.target.value))} />
          </label>
          <RatePreview game={game} civ={civ} give={give} get={get} perH={v} />
          <button className="btn pri" disabled={lim(game)} onClick={() => act((g, now) => createDeal(g, civ.id, pid, give, get, v, now))}>Firmar trueque</button>
          {lim(game) && <span className="small muted"> Ya tienes todos los trueques activos que permite tu Embajada.</span>}
        </div>
      ) : (
        <div className="small muted">{lvl === 0 ? "Hace falta una Embajada." : "Ninguna civilización quiere comerciar contigo ahora."}</div>
      )}
    </section>
  );
}

const lim = (g: GameState) => {
  const l = dealLimits(g);
  return l.active >= l.max;
};

function DealRow({ game, deal, act }: { game: GameState; deal: TradeDeal; act: Act }) {
  const civ = diplomacyOf(game).civs.find((c) => c.id === deal.civId);
  const p = game.planets.find((x) => x.id === deal.planetId);
  const cap = dealVolumeCap(game, civ);
  const [perH, setPerH] = useState(deal.givePerH);
  if (!civ) return null;
  const blocked = civ.war ? "En guerra: suspendido" : civ.gone ? "Ya no existe" : null;
  const days = deal.active ? ((game.now - deal.since) * game.speed) / 86_400_000 : 0;
  const trust = Math.min(BARTER.trustMax, BARTER.trustPerDay * days);
  return (
    <div className={`dp-deal ${deal.active && !blocked ? "on" : "off"}`}>
      <div className="dp-deal-head">
        <b>{civ.name}</b>
        <span className="small muted">· {p?.name ?? "?"}</span>
        <span className="spacer" />
        <label className="dp-switch">
          <input type="checkbox" checked={deal.active} disabled={!!blocked && !deal.active} onChange={(e) => act((g, now) => setDealActive(g, deal.id, e.target.checked, now))} />
          <span>{deal.active ? "Activo" : "Apagado"}</span>
        </label>
      </div>
      {blocked && <div className="small warn">{blocked}</div>}
      <div className="dp-flow">
        <span className="dp-out"><ResIcon r={deal.give} /> −{num(deal.givePerH)}/h</span>
        <span className="dp-arrow">⇄</span>
        <span className="dp-in"><ResIcon r={deal.get} /> +{num(Math.round(deal.givePerH * dealRate(game, deal)))}/h</span>
        <span className="small muted">confianza +{Math.round(trust * 100)} %</span>
      </div>
      <div className="row nomt">
        <input type="range" min={1} max={Math.max(1, cap)} value={Math.min(perH, cap)} onChange={(e) => setPerH(Number(e.target.value))} />
        <button className="btn small" disabled={perH === deal.givePerH} onClick={() => act((g, now) => setDealVolume(g, deal.id, Math.min(perH, cap), now))}>Cambiar a {num(Math.min(perH, cap))}/h</button>
        <button className="btn small ghost" onClick={() => act((g, now) => removeDeal(g, deal.id, now))}>Quitar</button>
      </div>
    </div>
  );
}
