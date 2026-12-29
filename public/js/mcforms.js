// The questions of JS8Spotter's numbered forms, in message order, each with its
// answers as [code, text]. The wording is that of the forms themselves, so a report
// means the same to every station. (F!505 has its own file, f505.js.)
//
// Form and answer wording: F!301 and F!304 Copyright Joseph D Lyman, KF7MIX (JS8Spotter);
// F!305 and F!306 Copyright Stephen Clay McGehee, KN4AM (SitRepNet.com). MIT licence.

const YES = [['1', 'Yes, fully functional'], ['2', 'Partially functional'], ['3', 'No'], ['4', 'Unknown']];
const CELL = [['1', 'Yes, calls and texts fully functional'], ['2', 'Partially functional, calls only'],
  ['3', 'Partially functional, texts only'], ['4', 'No'], ['5', 'Unknown']];

const SERVICES = [
  ['Phone landline functioning?', YES],
  ['Cell phone functioning?', CELL],
  ['Local AM/FM/TV stations broadcasting?', YES],
  ['Internet functioning?', YES],
  ['Public water works functioning?', YES],
  ['Commercial or backup power functioning?', [['1', 'Yes, fully functional'], ['2', 'Partially functional, commercial only'],
    ['3', 'Partially functional, commercial and backup available'], ['4', 'Partially functional, backup only'], ['5', 'No'], ['6', 'Unknown']]],
  ['Natural gas or propane functioning?', [['1', 'Yes, fully functional'], ['2', 'Partially functional, municipal natural gas'],
    ['3', 'Partially functional, individual propane'], ['4', 'No'], ['5', 'Unknown']]],
  ['NOAA Weather Radio broadcasting?', YES],
];

export const FORM_QUESTIONS = {
  301: [
    ['Operator reporting for', [['1', 'Self in QTH location'], ['2', 'Immediate area, see comments'],
      ['3', 'Town/city, see comments'], ['4', 'Region, see comments']]],
    ...SERVICES.slice(0, 5),
    ['Commercial power functioning?', YES],
    ['Natural gas supply functioning?', YES],
    SERVICES[7],
  ],
  304: SERVICES,
  305: [
    ['Situation time frame', [['0', 'General information, time frame unknown or not applicable'], ['1', 'Anticipated within the next week/month'],
      ['2', 'Imminent - hours to days'], ['3', 'Currently happening']]],
    ['Source reliability', [['A', 'Reliable - No doubt'], ['B', 'Usually Reliable - Minor doubt'],
      ['C', 'Fairly Reliable - Some doubt of authenticity'], ['D', 'Not Usually Reliable - Significant doubt about authenticity'],
      ['E', 'Unreliable - Lacking in authenticity'], ['F', 'Cannot be Judged - No basis for evaluating reliability']]],
    ['Information content', [['1', 'Confirmed - Confirmed by other independent sources, logical, consistent'],
      ['2', 'Probably True - Not confirmed, but logical and consistent'],
      ['3', 'Possibly True - Not confirmed, reasonably logical, agrees with other info'],
      ['4', 'Doubtfully True - Not confirmed, possible, not logical, no other info'],
      ['5', 'Improbable - Not confirmed, not logical, contradicted by other info'],
      ['6', 'Cannot be Judged - No basis for evaluating validity of information']]],
    ['Net or group activation, or individual preparedness', [['0', 'Awareness/Alert notification only. Routine schedules apply.'],
      ['1', 'Event-driven activation anticipated, but no plans available yet.'],
      ['2', 'See Additional Information for Activation or schedule info']]],
  ],
  306: [
    ['Power status over the last 48 hours', [['0', 'Power system functioning normally'], ['1', 'Brief power failure lasting < 5 minutes'],
      ['2', 'Power failure lasting > 5 minutes, but < 2 hours'], ['3', 'Power failure lasting > 2 hours, but < 24 hours'],
      ['4', 'Power failure lasting 24 hours or longer'], ['5', 'Power system unreliable - multiple power failures of any length'],
      ['6', 'Rolling brownouts (voltage dip), planned and announced'], ['7', 'Rolling blackouts (no power), planned and announced'],
      ['8', 'Total power failure']]],
    ['Grid down capabilities at your station', [
      ...[24, 48, 72].map((h, i) => [String(i + 1), `Battery for at least ${h}hrs of continuous low-duty-cycle operating, solar or generator charging available`]),
      ...[24, 48, 72].map((h, i) => [String(i + 4), `Battery for at least ${h}hrs of continuous low-duty-cycle operating, no off-grid charging ability`]),
      ['7', 'Limited (0-23hrs) or no battery capacity']]],
  ],
};

/** A received form's answers as [question, answer text]. */
export const answersOf = r => (FORM_QUESTIONS[r.form] || [])
  .map(([label, list], i) => [label, list.find(([code]) => code === r.answers?.[i])?.[1] || 'Unknown']);
