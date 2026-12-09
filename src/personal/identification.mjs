// Per-source operator identification (approved by Dream, 9 December 2026, 21:43). Each source's reviewed configuration states how a request to it
// must identify the program, from that source's own evidence:
//   product-only       the program's name and version only, e.g. "ObservablePersonal/0.5.0" (no archived condition asks for a contact route)
//   contact-url        the program's name and version and a contact URL (the evidence asks for a means of contact)
//   monitored-contact  as contact-url, and the route must be stated as monitored (the evidence makes a monitored route a condition)
//   unresolved         the evidence is not settled: no request is made to the source
// Absent counts as unresolved. The requirement never comes from publisher content or from a runtime option. Observable Public is not affected.
export const IDENTIFICATION_REQUIREMENTS = Object.freeze(['product-only', 'contact-url', 'monitored-contact']);
export function identificationOf(source) {
  const r = source && source.scope && source.scope.identification;
  return r && IDENTIFICATION_REQUIREMENTS.includes(r.requirement) ? r.requirement : null;   // null: unresolved or absent, which fails closed
}
