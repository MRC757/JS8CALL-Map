// SitRepNet's F!505 Area Assessment: the 32 questions in message order, each with
// its answers 3, 2, 1, 0 (X is unknown). The wording is that of the form itself, so
// a report means the same to every station.
//
// Form and answer wording: Copyright Stephen Clay McGehee, KN4AM (SitRepNet.com),
// MIT licence.

export const F505_SECTIONS = [
  ['Water', [
    ['Distribution', ['Water distributed to > 99% of the area', 'Water distributed to 50% - 99% of the area', 'Water distributed to < 50% of the area', 'Water distribution destroyed']],
    ['Quality', ['Tested/believed to be clean', 'Appears clean, no smell', 'Does not appear clean', 'Contaminated water']],
  ]],
  ['Sewage and trash', [
    ['Sewage system', ['Sewage system works consistently', 'Sewage system runs inconsistently', 'No waste treatment observed', 'Sewage system destroyed']],
    ['Sewage exposure', ['No standing sewage seen/smelled', 'Sewage can be smelled', 'Sewage seen, system down', 'Sewage seen and smelled, system broken']],
    ['Trash collection', ['Trash collection reliable, on schedule', 'Trash collection limited', 'No formal trash collection; trash buildup', 'No trash collection; trash buildup']],
    ['Trash disposal', ['Trash put in proper area/no health issue', 'Unknown where trash is being dumped', 'Trash dumped, could cause health issues', 'Trash buildup causing health issues']],
  ]],
  ['Power', [
    ['System', ['Power system works', 'Rolling brownouts', 'Power system unreliable/blackouts', 'Power system destroyed']],
    ['Distribution', ['> 99% of electric lines are up', '50% - 99% of electric lines are up', '< 50% of lines are up', 'Electric lines are down/inoperable/hot lines']],
    ['Grid', ['Power grid/station secure, controlled', 'Power grid/station unsecured', 'Power grid/station not working', 'Power grid/station destroyed']],
  ]],
  ['Communications', [
    ['Internet', ['Internet service reliable', 'Internet service fairly reliable', 'Internet service unreliable, down', 'Internet service destroyed']],
    ['Landline', ['Landline service reliable', 'Landline service fairly reliable', 'Landline service unreliable, down', 'Landline service destroyed']],
    ['Cell', ['Cell service reliable', 'Cell service fairly reliable', 'Cell service unreliable, down', 'Cell service destroyed']],
    ['Mass media', ['Mass media (radio, tv, newspaper) reporting', 'At least one form of media reporting', 'No media reporting', 'Mass media destroyed']],
    ['Postal', ['Postal system reliable', 'Postal system fairly reliable', 'Postal system unreliable, down', 'Postal system destroyed']],
  ]],
  ['Economy', [
    ['Residential areas', ['Residential areas are strong, secure', 'Residential areas are damaged', 'Residential areas should not be occupied', 'Residential areas destroyed']],
    ['Employment', ['Unemployment < 5%', 'Unemployment 6% - 49% and rising', 'Unemployment > 50%', 'Virtually no one going to work']],
    ['Retail', ['Normal commerce in established stores', 'Increasing reliance on local farmer\'s markets', 'Open black market with barter economy', 'Private barter exchanges only']],
    ['Means of exchange', ['Cash and credit cards readily accepted', 'Cash only with barter increasingly common', 'Cash losing value in favor of barter', 'Black market and barter economy']],
    ['Commercial buildings', ['> 95% of commercial buildings fully functioning', '60% - 95% of commercial buildings functional', '10% - 60% of commercial buildings functional', '< 10% of commercial buildings functional']],
  ]],
  ['Transportation', [
    ['Roads', ['Roads are navigable, serviceable', 'Road(s) partially damaged, affecting flow of traffic', 'Extensive damage to road(s), un-navigable to most', 'Road systems destroyed']],
    ['Bridges', ['Bridges are navigable, serviceable', 'Bridge(s) partially damaged, affecting flow of traffic', 'Extensive damage to bridge(s), un-navigable to most', 'Bridge(s) destroyed']],
    ['Airports', ['Airport is supporting traffic', 'Airport inconsistently supporting traffic', 'Airport damaged, closed', 'Airport destroyed']],
  ]],
  ['Medical', [
    ['Facilities', ['Medical facilities are up and running', 'Medical facilities overcrowded, but running', 'Medical facilities not running', 'Medical facilities destroyed']],
    ['Supplies', ['Medical facilities are well-supplied', 'Medical facilities under-supplied', 'Medical facilities unsupplied', 'Medical supply services destroyed']],
    ['Emergency services', ['Emergency services up and running', 'Emergency services understaffed but running', 'Emergency services not running', 'Emergency services destroyed']],
  ]],
  ['Public safety', [
    ['Police', ['Police working with access to 100% of area', 'Police working with access to 50% - 99% of areas', 'Police not working', 'Police destroyed']],
    ['Fire department', ['Fire dept. working with access to 100% of area', 'Fire dept. working with access to 50% - 99% of areas', 'Fire dept. not working', 'Fire dept. destroyed']],
    ['Crime', ['Crime in area is not an issue', 'Crime occurs; majority of locals law-abiding', 'Crime rampant, wide-scale looting/theft/etc.', 'Crime a major problem; majority of locals not law-abiding']],
  ]],
  ['Community', [
    ['Leadership', ['Community leaders involved, reliable', 'Community leaders involved but unreliable', 'Community leaders not involved in community', 'Community leadership destroyed']],
    ['Social tension', ['No apparent ethnic/religious/social tension', 'Increased ethnic/religious/social tension', 'Ethnic/religious/social tension causing sporadic violence', 'Ethnic/religious/social tension causing widespread violence, war']],
    ['Civil disturbance', ['Calm, normal commerce and social activities', 'Protests and demonstrations with moderate disruption', 'Wide-scale rioting, looting, arson with major disruption', 'Uncontrolled anarchy, almost all commerce and travel stopped']],
    ['Controlling authority', ['Elected civilian government', 'Heavy police presence', 'National Guard/Military, Martial Law', 'Gangs, local warlords, foreign military']],
  ]],
];

/** Answer → [name, status colour]. */
export const F505_ANSWERS = { 3: ['Normal', '1'], 2: ['Degraded', '2'], 1: ['Severe', '3'], 0: ['Critical', '3'], X: ['Unknown', '4'] };
