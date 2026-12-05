// P2. The Personal readiness report. Separate from the Public readiness report and never merged with it: the Public five-independent-publisher
// launch gate does not apply here. Each figure is its own list, counted from effective purposes (confirmed, evidenced, not withdrawn, not
// expired). Fictional sources are listed apart and never counted as real ready publishers. Operational activity is reported only once it has
// been separately verified; nothing here probes a feed.
import { PURPOSES, purposeStates, capabilities } from './permissions.mjs';

export function personalReadiness(cfg, { asOf } = {}) {
  const publicById = Object.fromEntries((cfg.publicRecords || []).map(r => [r.id, r]));
  const rows = cfg.sources.map(s => {
    const opts = { asOf, publicSource: s.sharedWithPublic ? publicById[s.sharedWithPublic] : null };
    const st = purposeStates(s, opts), cap = capabilities(s, opts);
    return { s, st, cap, fictional: s.fictional === true || cfg.fictional === true };
  });
  const ids = (rs, f) => rs.filter(f).map(r => r.s.id);
  const lists = rs => ({
    assessedForBasicReading: ids(rs, r => r.st['read-display'].state !== 'absent'),
    basicReading: ids(rs, r => r.cap['read-headlines'].available),
    automatedRetrieval: ids(rs, r => r.cap['auto-refresh'].available),
    storage: ids(rs, r => r.cap['local-retention'].available),
    excerpts: ids(rs, r => r.cap['show-excerpts'].available),
    categorisation: ids(rs, r => r.cap.categorise.available),
    grouping: ids(rs, r => r.cap.group.available),
    otherAnalysis: ids(rs, r => r.cap.analyse.available),
    images: ids(rs, r => r.cap['show-images'].available),
  });
  const real = rows.filter(r => !r.fictional), fict = rows.filter(r => r.fictional);
  const unavailable = rows.map(r => ({
    source: r.s.id, fictional: r.fictional,
    purposes: Object.fromEntries(PURPOSES.filter(p => !r.st[p].effective).map(p => [p, r.st[p].reason])),
  })).filter(x => Object.keys(x.purposes).length);
  const f = lists(fict), r0 = lists(real);
  const gaps = Object.keys(r0).filter(k => k !== 'assessedForBasicReading').filter(k => r0[k].length === 0);
  return {
    product: 'personal', asOf, fictional: cfg.fictional === true,
    gate: 'The Public five-independent-publisher launch gate does not apply to Personal; there is no Personal launch gate in this report.',
    real: { sourceCount: real.length, ...r0 },
    fictional_sources_shown_for_demonstration_only: { sourceCount: fict.length, ...f },
    pendingProhibitedOrLapsedPurposes: unavailable,
    coverageGaps: { purposesWithNoRealSource: gaps, note: real.length ? '' : 'No real source has been assessed in this configuration, so every purpose is a gap. Fictional sources do not fill it.' },
    operationalActivity: 'not verified: no feed has been requested; this report states permissions only',
  };
}

export function renderReadiness(rep) {
  const L = [`# Observable Personal readiness (${rep.fictional ? 'FICTIONAL starter pack' : 'configuration'}), as of ${rep.asOf}`, '', rep.gate, ''];
  const sect = (title, o) => { L.push(`## ${title} (${o.sourceCount} source${o.sourceCount === 1 ? '' : 's'})`, '');
    for (const [k, v] of Object.entries(o)) if (k !== 'sourceCount') L.push(`- ${k}: ${v.length ? v.join(', ') : 'none'}`); L.push(''); };
  sect('Real sources', rep.real); sect('Fictional sources (demonstration only; never counted as real ready publishers)', rep.fictional_sources_shown_for_demonstration_only);
  L.push('## Purposes that are pending, prohibited, withdrawn, expired or absent', '');
  for (const u of rep.pendingProhibitedOrLapsedPurposes) L.push(`- ${u.source}: ${Object.entries(u.purposes).map(([p, r]) => `${p} (${r})`).join(', ')}`);
  L.push('', '## Coverage gaps', '', rep.coverageGaps.purposesWithNoRealSource.length ? `Purposes with no real source: ${rep.coverageGaps.purposesWithNoRealSource.join(', ')}. ${rep.coverageGaps.note}` : 'none', '', '## Operational activity', '', rep.operationalActivity, '');
  return L.join('\n');
}
