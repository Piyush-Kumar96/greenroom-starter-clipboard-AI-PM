#!/usr/bin/env python3
"""
Greenroom case-study analysis.

Runs four analyses against data/greenroom.db and (Info 3) writes a
`settlements_v2` table with a recomputed settlement for every show.

  Info 1  Revenue concentration  (gross box office by agency/show/deal/artist/genre)
  Info 2  Expense approval       (category, deal type, description pattern mining)
  Info 3  Settlement V2 engine   (all deal types) + variance vs recorded number
  Info 4  Free-text mining       (deal notes, settlement notes, expense desc)

Output: human-readable to stdout, machine copy to scripts/analysis_output.txt
"""

import json
import re
import sqlite3
import sys
from collections import Counter, defaultdict
from io import StringIO

DB = "data/greenroom.db"
CAPACITY_FALLBACK = 650  # The Crescent — single venue in the dataset

buf = StringIO()


def out(*a):
    line = " ".join(str(x) for x in a)
    print(line)
    buf.write(line + "\n")


def money(x):
    return f"${x:,.0f}"


def pct(x):
    return f"{x*100:.1f}%"


con = sqlite3.connect(DB)
con.row_factory = sqlite3.Row
c = con.cursor()


# ---------- load reference data ----------
def rows(q):
    return [dict(r) for r in c.execute(q).fetchall()]


venues = {v["id"]: v for v in rows("SELECT * FROM venues")}
agencies = {a["id"]: a for a in rows("SELECT * FROM agencies")}
agents = {a["id"]: a for a in rows("SELECT * FROM agents")}
artists = {a["id"]: a for a in rows("SELECT * FROM artists")}
shows = {s["id"]: s for s in rows("SELECT * FROM shows")}
deals = {d["show_id"]: d for d in rows("SELECT * FROM deals")}
settlements = {s["show_id"]: s for s in rows("SELECT * FROM settlements")}

# per-show aggregates
gross_by_show = {}
fees_by_show = {}
qty_by_show = {}
for r in rows("SELECT show_id, SUM(gross) g, SUM(fees) f, SUM(qty) q FROM ticket_sales GROUP BY show_id"):
    gross_by_show[r["show_id"]] = r["g"] or 0
    fees_by_show[r["show_id"]] = r["f"] or 0
    qty_by_show[r["show_id"]] = r["q"] or 0

expenses_by_show = defaultdict(list)
for e in rows("SELECT * FROM expenses"):
    expenses_by_show[e["show_id"]].append(e)

comps_by_show = defaultdict(list)
for cp in rows("SELECT * FROM comps"):
    comps_by_show[cp["show_id"]].append(cp)


def agency_for_show(sid):
    sh = shows.get(sid)
    if not sh:
        return ("(unknown)", "(unknown)")
    ar = artists.get(sh["artist_id"])
    if not ar:
        return ("(unknown)", "(unknown)")
    ag = agents.get(ar.get("agent_id"))
    if not ag:
        return ("(no agent)", ar["name"])
    agency = agencies.get(ag.get("agency_id"))
    return (agency["name"] if agency else "(no agency)", ar["name"])


# =====================================================================
# INFO 1 — REVENUE CONCENTRATION
# =====================================================================
out("\n" + "=" * 70)
out("INFO 1 — REVENUE CONCENTRATION (gross box office, all 537 shows)")
out("=" * 70)

total_gross = sum(gross_by_show.values())
out(f"Total gross box office across {len(gross_by_show)} shows: {money(total_gross)}")


def concentration(title, keyfn, top_n=10):
    agg = defaultdict(float)
    cnt = defaultdict(int)
    for sid, g in gross_by_show.items():
        k = keyfn(sid)
        agg[k] += g
        cnt[k] += 1
    ranked = sorted(agg.items(), key=lambda kv: kv[1], reverse=True)
    out(f"\n--- {title} ({len(ranked)} distinct) ---")
    top = ranked[:top_n]
    top_sum = sum(v for _, v in top)
    for i, (k, v) in enumerate(top, 1):
        out(f"{i:2}. {str(k)[:42]:42} {money(v):>12}  {pct(v/total_gross):>7}  ({cnt[k]} shows)")
    tail = ranked[top_n:]
    tail_sum = sum(v for _, v in tail)
    out(f"    Top {len(top)} = {money(top_sum)} ({pct(top_sum/total_gross)} of gross)")
    out(f"    Remaining {len(tail)} = {money(tail_sum)} ({pct(tail_sum/total_gross)})")
    return ranked


concentration("By AGENCY (highest-paying customers)", lambda s: agency_for_show(s)[0])
concentration("By SHOW", lambda s: f"{s} / {agency_for_show(s)[1]} / {shows[s]['date']}")
concentration("By DEAL TYPE", lambda s: deals.get(s, {}).get("deal_type", "(no deal)"), top_n=10)
concentration("By ARTIST", lambda s: agency_for_show(s)[1])
concentration("By GENRE", lambda s: artists.get(shows[s]["artist_id"], {}).get("genre") or "(none)", top_n=10)


# =====================================================================
# INFO 2 — EXPENSE APPROVAL
# =====================================================================
out("\n" + "=" * 70)
out("INFO 2 — EXPENSE APPROVAL ANALYSIS")
out("=" * 70)

all_exp = rows("SELECT * FROM expenses")
out(f"Total expense rows: {len(all_exp)}  | total amount: "
    f"{money(sum(e['amount'] for e in all_exp))}")

out("\n--- Approval by CATEGORY (count approved / total, $ approved / total) ---")
by_cat = defaultdict(lambda: [0, 0, 0.0, 0.0])
for e in all_exp:
    s = by_cat[e["category"]]
    s[1] += 1
    s[3] += e["amount"]
    if e["approved"]:
        s[0] += 1
        s[2] += e["amount"]
for cat, (na, nt, aa, at) in sorted(by_cat.items(), key=lambda kv: -kv[1][3]):
    out(f"{cat:14} {na:4}/{nt:4} appr ({pct(na/nt):>6})  "
        f"$ {money(aa):>10}/{money(at):<10} ({pct(aa/at) if at else 'n/a':>6} $ approved)")

out("\n--- Approval by DEAL TYPE ---")
dt_cat = defaultdict(lambda: [0, 0, 0.0, 0.0])
for e in all_exp:
    dt = deals.get(e["show_id"], {}).get("deal_type", "(no deal)")
    s = dt_cat[dt]
    s[1] += 1
    s[3] += e["amount"]
    if e["approved"]:
        s[0] += 1
        s[2] += e["amount"]
for dt, (na, nt, aa, at) in sorted(dt_cat.items(), key=lambda kv: -kv[1][1]):
    out(f"{dt:22} {na:4}/{nt:4} appr ({pct(na/nt):>6})  $ approved {pct(aa/at) if at else 'n/a'}")

out("\n--- Approval by DEAL TYPE x CATEGORY (rejection hotspots, >=10 rows) ---")
dtc = defaultdict(lambda: [0, 0])
for e in all_exp:
    dt = deals.get(e["show_id"], {}).get("deal_type", "(no deal)")
    s = dtc[(dt, e["category"])]
    s[1] += 1
    if e["approved"]:
        s[0] += 1
hot = sorted(((k, v) for k, v in dtc.items() if v[1] >= 10),
             key=lambda kv: kv[1][0] / kv[1][1])
for (dt, cat), (na, nt) in hot[:15]:
    out(f"{dt:20} {cat:12} {na:3}/{nt:3} approved ({pct(na/nt)})")

out("\n--- Description keyword -> approval rate (keywords with >=8 rows) ---")
kw_stat = defaultdict(lambda: [0, 0])
STOP = {"the", "a", "an", "for", "of", "to", "and", "in", "on", "-", "—", "&", "1"}
for e in all_exp:
    d = (e["description"] or "").lower()
    for w in set(re.findall(r"[a-z][a-z0-9']{2,}", d)):
        if w in STOP:
            continue
        s = kw_stat[w]
        s[1] += 1
        if e["approved"]:
            s[0] += 1
kws = [(w, na, nt) for w, (na, nt) in kw_stat.items() if nt >= 8]
kws.sort(key=lambda x: x[1] / x[2])
out("Lowest-approval keywords:")
for w, na, nt in kws[:18]:
    out(f"  {w:18} {na:3}/{nt:3} approved ({pct(na/nt)})")
out("Highest-approval keywords (sample):")
for w, na, nt in sorted(kws, key=lambda x: -x[1] / x[2])[:6]:
    out(f"  {w:18} {na:3}/{nt:3} approved ({pct(na/nt)})")


# =====================================================================
# INFO 3 — SETTLEMENT V2 ENGINE
# =====================================================================
out("\n" + "=" * 70)
out("INFO 3 — SETTLEMENT V2 ENGINE  (all deal types)")
out("=" * 70)


def parse_json(s):
    if not s:
        return []
    try:
        v = json.loads(s)
        return v if isinstance(v, list) else []
    except Exception:
        return []


def compute_v2(sid):
    """Recompute settlement for one show. Returns dict + audit trail."""
    deal = deals.get(sid)
    sh = shows.get(sid)
    cap = venues.get(sh["venue_id"], {}).get("capacity", CAPACITY_FALLBACK) if sh else CAPACITY_FALLBACK
    gross = gross_by_show.get(sid, 0.0)
    fees = fees_by_show.get(sid, 0.0)
    qty = qty_by_show.get(sid, 0)

    # comps that count toward gross get added to the percentage basis
    comp_addon = sum(cp["count"] * cp["face_value"]
                     for cp in comps_by_show.get(sid, [])
                     if cp["counts_toward_gross"])
    gross_for_pct = gross + comp_addon

    # deductible expenses: approved AND not absorbed by the venue
    exps = expenses_by_show.get(sid, [])
    deductible = [e for e in exps if e["approved"] and not e["absorbed_by_venue"]]
    hosp = sum(e["amount"] for e in deductible if e["category"] == "hospitality")
    other = sum(e["amount"] for e in deductible if e["category"] != "hospitality")
    raw_deductible = hosp + other

    notes = []
    if deal:
        hcap = deal.get("hospitality_cap")
        if hcap is not None and hosp > hcap:
            notes.append(f"hospitality {money(hosp)} capped to {money(hcap)} "
                         f"(venue absorbs {money(hosp-hcap)})")
            hosp = hcap
        capped_expenses = hosp + other
        ecap = deal.get("expense_cap")
        if ecap is not None and capped_expenses > ecap:
            notes.append(f"expenses {money(capped_expenses)} capped to {money(ecap)}")
            capped_expenses = ecap
    else:
        capped_expenses = raw_deductible

    net = gross - fees - capped_expenses          # net after expenses
    net_for_pct = gross_for_pct - fees - capped_expenses

    dt = deal["deal_type"] if deal else None
    g_amt = deal.get("guarantee_amount") if deal else None
    p = deal.get("percentage") if deal else None
    basis = deal.get("percentage_basis") if deal else None

    # ---- base deal payout ----
    base = 0.0
    formula = "unknown"
    if dt == "flat":
        base = g_amt or 0.0
        formula = f"flat guarantee {money(base)}"
    elif dt == "percentage_of_gross":
        base = (p or 0) * gross_for_pct
        formula = f"{pct(p or 0)} x gross {money(gross_for_pct)}"
    elif dt == "percentage_of_net":
        base = (p or 0) * net_for_pct
        formula = f"{pct(p or 0)} x net {money(net_for_pct)}"
    elif dt == "vs":
        b = net_for_pct if basis == "net" else gross_for_pct
        pct_side = (p or 0) * b
        base = max(g_amt or 0.0, pct_side)
        formula = (f"max(guar {money(g_amt or 0)}, {pct(p or 0)} x "
                   f"{basis or 'gross'} {money(b)} = {money(pct_side)})")
    elif dt == "door":
        # Door deal: artist takes the door (net ticket money) less show costs;
        # venue keeps the bar. No guarantee/percentage in the data for these.
        base = net
        formula = f"door = net box office after expenses {money(net)}"

    # ---- bonuses (bonuses_json) ----
    bonuses = parse_json(deal.get("bonuses_json")) if deal else []
    bonus_total = 0.0
    ratchet_pct = None
    for b in bonuses:
        bt = b.get("type")
        if bt == "gross_threshold":
            if gross_for_pct >= b.get("threshold", 1e18):
                bonus_total += b.get("amount", 0)
                notes.append(f"bonus {b.get('label','')}: +{money(b.get('amount',0))}")
        elif bt == "sellout":
            if cap and qty >= 0.95 * cap:
                bonus_total += b.get("amount", 0)
                notes.append(f"bonus sellout: +{money(b.get('amount',0))}")
        elif bt == "attendance_threshold":
            if qty >= b.get("threshold", 1e18):
                bonus_total += b.get("amount", 0)
                notes.append(f"bonus attendance: +{money(b.get('amount',0))}")
        elif bt == "tier_ratchet":
            sold_frac = (qty / cap) if cap else 0
            for tier in b.get("tiers", []):
                lo = tier.get("from", 0)
                hi = tier.get("to")
                if sold_frac >= lo and (hi is None or sold_frac < hi):
                    ratchet_pct = tier.get("percentage")
            if ratchet_pct is not None and dt in ("vs", "percentage_of_net",
                                                  "percentage_of_gross"):
                b2 = net_for_pct if basis == "net" else gross_for_pct
                ratchet_side = ratchet_pct * b2
                if dt == "vs":
                    new_base = max(g_amt or 0.0, ratchet_side)
                else:
                    new_base = ratchet_side
                notes.append(f"tier ratchet -> {pct(ratchet_pct)} "
                             f"(base {money(base)} -> {money(new_base)})")
                base = new_base

    payout_pre_recoup = base + bonus_total

    # ---- recoups (settlement.recoups_json) deducted off the top ----
    st = settlements.get(sid)
    recoups = parse_json(st.get("recoups_json")) if st else []
    recoup_agreed = sum(r.get("amount", 0) for r in recoups if r.get("status") == "agreed")
    recoup_disputed = sum(r.get("amount", 0) for r in recoups if r.get("status") == "disputed")

    final_v2 = payout_pre_recoup - recoup_agreed

    recorded = st.get("total_to_artist") if st else None
    variance = (recorded - final_v2) if recorded is not None else None

    supported_by_current_engine = dt in ("flat", "percentage_of_gross")

    return {
        "show_id": sid,
        "deal_type": dt,
        "gross_box_office": round(gross, 2),
        "fees": round(fees, 2),
        "comp_addon_to_gross": round(comp_addon, 2),
        "raw_deductible_expenses": round(raw_deductible, 2),
        "capped_expenses": round(capped_expenses, 2),
        "net_after_expenses": round(net, 2),
        "base_payout": round(base, 2),
        "bonus_total": round(bonus_total, 2),
        "payout_pre_recoup": round(payout_pre_recoup, 2),
        "recoup_agreed": round(recoup_agreed, 2),
        "recoup_disputed": round(recoup_disputed, 2),
        "total_to_artist_v2": round(final_v2, 2),
        "recorded_total_to_artist": round(recorded, 2) if recorded is not None else None,
        "variance_recorded_minus_v2": round(variance, 2) if variance is not None else None,
        "supported_by_current_engine": int(supported_by_current_engine),
        "formula": formula,
        "audit_notes": " | ".join(notes),
    }


results = [compute_v2(sid) for sid in shows]

# ---- write settlements_v2 table ----
c.execute("DROP TABLE IF EXISTS settlements_v2")
c.execute("""
CREATE TABLE settlements_v2 (
  show_id TEXT PRIMARY KEY,
  deal_type TEXT,
  gross_box_office REAL,
  fees REAL,
  comp_addon_to_gross REAL,
  raw_deductible_expenses REAL,
  capped_expenses REAL,
  net_after_expenses REAL,
  base_payout REAL,
  bonus_total REAL,
  payout_pre_recoup REAL,
  recoup_agreed REAL,
  recoup_disputed REAL,
  total_to_artist_v2 REAL,
  recorded_total_to_artist REAL,
  variance_recorded_minus_v2 REAL,
  supported_by_current_engine INTEGER,
  formula TEXT,
  audit_notes TEXT
)""")
cols = list(results[0].keys())
c.executemany(
    f"INSERT INTO settlements_v2 ({','.join(cols)}) VALUES ({','.join('?'*len(cols))})",
    [tuple(r[k] for k in cols) for r in results],
)
con.commit()
out(f"settlements_v2 written: {len(results)} rows")

# ---- variance analysis ----
withvar = [r for r in results if r["variance_recorded_minus_v2"] is not None]
abs_var = [abs(r["variance_recorded_minus_v2"]) for r in withvar]
exact = sum(1 for v in abs_var if v < 1)
within50 = sum(1 for v in abs_var if v <= 50)
big = sorted(withvar, key=lambda r: -abs(r["variance_recorded_minus_v2"]))
out(f"\nShows with recorded number: {len(withvar)}")
out(f"  V2 matches recorded within $1 : {exact} ({pct(exact/len(withvar))})")
out(f"  Within $50                    : {within50} ({pct(within50/len(withvar))})")
out(f"  Total |variance|              : {money(sum(abs_var))}")
out(f"  Mean |variance| per show      : {money(sum(abs_var)/len(withvar))}")

out("\n--- Mean |variance| by deal type ---")
dv = defaultdict(list)
for r in withvar:
    dv[r["deal_type"]].append(abs(r["variance_recorded_minus_v2"]))
for dt, vs in sorted(dv.items(), key=lambda kv: -sum(kv[1]) / len(kv[1])):
    out(f"  {dt:22} n={len(vs):3}  mean |var| {money(sum(vs)/len(vs)):>9}  "
        f"total {money(sum(vs)):>11}")

out("\n--- Top 15 absolute variances (recorded - v2) ---")
for r in big[:15]:
    out(f"  {r['show_id']:14} {r['deal_type']:18} "
        f"recorded {money(r['recorded_total_to_artist']):>10} "
        f"v2 {money(r['total_to_artist_v2']):>10} "
        f"var {money(r['variance_recorded_minus_v2']):>9}")

# revenue at risk: shows the CURRENT engine cannot settle
unsupported = [r for r in results if not r["supported_by_current_engine"]]
unsup_gross = sum(r["gross_box_office"] for r in unsupported)
out(f"\n--- Current-engine coverage gap ---")
out(f"Shows current engine CANNOT settle (not flat / %-of-gross): "
    f"{len(unsupported)}/{len(results)} ({pct(len(unsupported)/len(results))})")
out(f"Gross box office on those shows: {money(unsup_gross)} "
    f"({pct(unsup_gross/total_gross)} of all gross)")

# Coastal Spell sanity check
cs = c.execute("SELECT id FROM shows WHERE id LIKE '%coastal%' OR id LIKE '%dispute%'").fetchall()
for r_ in cs:
    cv = next((x for x in results if x["show_id"] == r_["id"]), None)
    if cv:
        out(f"\nCoastal Spell check [{r_['id']}]: v2={money(cv['total_to_artist_v2'])} "
            f"recorded={money(cv['recorded_total_to_artist'] or 0)} "
            f"formula: {cv['formula']}")


# =====================================================================
# INFO 4 — FREE-TEXT MINING
# =====================================================================
out("\n" + "=" * 70)
out("INFO 4 — FREE-TEXT MINING")
out("=" * 70)

deal_notes = [d["deal_notes_freetext"] for d in deals.values() if d.get("deal_notes_freetext")]
sett_notes = [s["notes"] for s in settlements.values() if s.get("notes")]
sett_signoff = [s["signoff_text"] for s in settlements.values() if s.get("signoff_text")]
exp_desc = [e["description"] for e in all_exp if e.get("description")]

out(f"deal_notes_freetext populated: {len(deal_notes)}/{len(deals)}")
out(f"settlement notes populated   : {len(sett_notes)}/{len(settlements)}")
out(f"settlement signoff populated : {len(sett_signoff)}/{len(settlements)}")
out(f"expense descriptions         : {len(exp_desc)}/{len(all_exp)}")

THEMES = {
    "ambiguous deal terms": r"ambig|unclear|either way|interpret|two ways|read it|grey|gray|tbd|confirm w|verbal|per call|per email|handshake",
    "recoup/marketing dispute": r"recoup|marketing recoup|co-?op|against gross|in addition to cap|inside the cap",
    "hospitality over cap": r"hospitalit|rider|over cap|over the cap|whiskey|catering|absorb",
    "bonus/walkout in prose only": r"walkout|sellout|bonus|if gross|tier|ratchet|escalat|over \$",
    "expense cap confusion": r"expense cap|capped|cap of|nut|house nut",
    "comps toward gross": r"comp|guest list|counts toward|gl ",
    "verbal/side agreement": r"verbal|side deal|agreed on the phone|texted|handshake|per conversation|off the books",
    "dispute / pushback": r"disput|pushback|contest|escalat|disagree|fight|wrong|error|mistake",
    "trust / show the work": r"trust|show the work|breakdown|provenance|source|receipt|reconcile|tie out",
    "venue absorbed cost": r"absorb|ate it|eat it|on us|comp'd|good will|goodwill",
}


def theme_scan(label, corpus):
    out(f"\n--- {label} (n={len(corpus)}) ---")
    for theme, rx in THEMES.items():
        pat = re.compile(rx, re.I)
        hits = [t for t in corpus if pat.search(t)]
        if hits:
            out(f"  {theme:32} {len(hits):4} ({pct(len(hits)/len(corpus))})")
            ex = hits[0].strip().replace("\n", " ")
            out(f"      e.g. \"{ex[:130]}\"")


theme_scan("DEAL NOTES freetext", deal_notes)
theme_scan("SETTLEMENT notes", sett_notes)
theme_scan("EXPENSE descriptions", exp_desc)

# data-trap: status vs signoff drift
out("\n--- DATA INTEGRITY: status vs signoff/notes drift ---")
drift = []
for sid, s in settlements.items():
    so = (s.get("signoff_text") or "").lower()
    nt = (s.get("notes") or "").lower()
    positive = any(w in so or w in nt for w in
                   ["looks good", "all good", "signed off", "approved", "no issues", "agreed"])
    if s["status"] in ("disputed", "voided") and positive:
        drift.append((sid, s["status"], (s.get("signoff_text") or s.get("notes") or "")[:70]))
out(f"Settlements flagged disputed/voided but with positive signoff/notes: {len(drift)}")
for sid, stt, txt in drift[:12]:
    out(f"  {sid:14} status={stt:9} signoff=\"{txt}\"")

# bonus mismatch: prose mentions bonus structure but bonuses_json empty
out("\n--- BONUS GHOST: deal prose implies a bonus but bonuses_json empty ---")
ghost = 0
ghost_ex = []
bonus_rx = re.compile(r"walkout|sellout|bonus|if gross|tier|ratchet|escalat|\bover \$|\+\$", re.I)
for d in deals.values():
    txt = d.get("deal_notes_freetext") or ""
    has_json = bool((d.get("bonuses_json") or "").strip() and d.get("bonuses_json") != "[]")
    if bonus_rx.search(txt) and not has_json:
        ghost += 1
        if len(ghost_ex) < 6:
            ghost_ex.append((d["show_id"], d["deal_type"], txt.strip().replace("\n", " ")[:110]))
out(f"Deals with bonus-like prose but NO bonuses_json: {ghost}/{len(deals)}")
for sid, dt, t in ghost_ex:
    out(f"  {sid:14} {dt:18} \"{t}\"")

con.close()

with open("scripts/analysis_output.txt", "w") as f:
    f.write(buf.getvalue())
out("\n[written to scripts/analysis_output.txt]")
