/* THE ADMISSION FORM, written once. The public page draws it from this list, the server checks every answer against it,
 * and the Admissions tab shows an application with it. It follows the paper and website form of Jamia tul Madinah USA
 * (jamiatulmadinahusa.com/forms.php) and its requirements page (admission-req.php), field for field.
 *
 * A field: { k: key, label, type, req, opts, show, w, max, ph, note }
 *   type   text | date | tel | email | yesno | select | textarea | check | sign
 *   show   { k, eq } shown (and kept) only when that answer is eq; eq may be a list: shown when any of them matches
 *   w      how wide on a large screen: 1 a third, 2 two thirds, 3 the whole row (the standard for long answers)
 * Things added to the website form are marked ADDED. */

export const FORM_VER = 1;

/* The requirements page, as it stands on the website. */
export const REQUIREMENTS = {
  documents: [
    'Completed and signed Application Form',
    'Copy of Birth Certificate',
    'Copy of Valid Passport or Permanent Resident Card',
    'High School Diploma and Transcript (School Report if student is still in High School)',
    'Letter of Recommendation from Nigran of Dawat-e-Islami for city',
    'Two recent passport size photos',
    'Character reference letter',
    'Transcripts of all schools and college (if any) previously attended'
  ],
  guidelines: [
    'The student should be Sunni and adhere to the correct Islamic beliefs in accordance with the Sunni Sufi creed of Ahlus Sunnah.',
    'The student should be ready to participate in any activity of Dawat-e-Islami, while enrolled in Jamia tul Madinah.',
    'The student should follow the orders from Markazi Shura (central executive board) of Dawat-e-Islami, and the Administration of Jamia tul Madinah USA.',
    'The student should NOT beg for money.',
    'The student should not be convicted for any misdemeanor or felony.',
    'The student should follow the guidelines given by the Administration of Jamia tul Madinah USA at all times.',
    'Jamia tul Madinah is not responsible for a student leaving the premises without permission.',
    'The student who is found to have left without permission will be suspended from attending any classes until such suspension is cancelled by the Administration of Jamia tul Madinah USA.',
    'A minimum of one week notice is required for any leave of absence greater than 3 days and will require the approval of the principal.',
    'No outside visitors are allowed to stay in Jamia tul Madinah without the permission of the Administration.',
    'A student is not allowed to leave the premises to go to any Programs, Mehfil and or events without the permission of the Administration of Jamia tul Madinah.',
    'The students should secure their own belongings. The Administration of Jamia tul Madinah will not be responsible for any lost or stolen items.',
    'The students will have to attend the Thursday Weekly Congregational Ijtima of Dawat-e-Islami.',
    'A minimum of 80% attendance is required to take the yearly examination. Any student who does not fulfill this criterion will not be allowed in the examination hall.',
    'A student is required to take all of Jamia tul Madinah\'s examinations and Ijtimas. Failure to do so without any notification or permission can result in a suspension.',
    'To go outside of the Jamia building during break time without permission of the dean is not permissible.',
    'The administration of Jamia tul Madinah has the right to transfer and or suspend any of the students when necessary.',
    'The administration of Jamia tul Madinah has the right to give admission in any of its branches.',
    'The students will have to follow the Madani Uniform (details are given below).'
  ],
  uniform: [
    'Fistful Beard, Imamah of seven colors (Green, Black, White, Smoke Grey, Saffron, Yellow, and striped Red), White Thobe/Kurta halfway down the shin, according to Sunnah.',
    'Miswak noticeable in the front pocket, and Brown sheet to do veil while sitting, is appreciated.',
    'Each resident student should have at least three Uniforms.',
    'Use of tobacco is not allowed. Failure to abide by this rule could result in suspension or even being expelled.',
    'Any part-time job while enrolled at Jamia tul Madinah is not allowed unless written approval is granted by the Administration of Jamia tul Madinah.',
    'Residing Students are only permitted to meet those family members whose names are mentioned on the admission form.',
    'Cellphones, Tablets, Laptops or MP3/MP4 devices are not permitted in Jamia tul Madinah. In case of need, permission can be taken from the Administration of Jamia tul Madinah.'
  ],
  removal: [
    'Any action that contradicts any Islamic ruling, local or federal laws or is against the policies of Dawat-e-Islami will result in the student being expelled from Jamia tul Madinah.',
    'If the student does not follow the rules of Jamia tul Madinah.',
    'If the student becomes habitual of being absent for more than three days without permission. (If this is done more than twice, it will be counted as habitual.)',
    'Damaging any property of Dawat-e-Islami or Jamia tul Madinah.',
    'Misbehaving with any of the administration, teachers or employees of Jamia tul Madinah.',
    'Being habitual of fighting or using bad language with anyone on campus and in the residence area.'
  ]
};

/* The documents an applicant can send, each with its own place on the form. */
export const DOCS = [
  { k: 'birth', label: 'Copy of Birth Certificate' },
  { k: 'passport', label: 'Copy of Valid Passport or Permanent Resident Card' },
  { k: 'diploma', label: 'High School Diploma and Transcript (School Report if still in High School)' },
  { k: 'recommend', label: 'Letter of Recommendation from Nigran of Dawat-e-Islami for city' },
  { k: 'photos', label: 'Two recent passport size photos' },
  { k: 'character', label: 'Character reference letter' },
  { k: 'transcripts', label: 'Transcripts of all schools and college (if any) previously attended' },
  { k: 'other', label: 'Anything else (for example, details for a Yes answer under Discipline)' }
];

const YN = ['Yes', 'No'];
export const SECTIONS = [
  { id: 'student', title: 'Student Information', fields: [
    { k: 'campus', label: 'Campus you are applying to', type: 'select', opts: 'campuses', req: 1, w: 3, note: 'ADDED' },
    { k: 's_first', label: 'First name', type: 'text', req: 1 },
    { k: 's_middle', label: 'Middle name (if any)', type: 'text' },
    { k: 's_last', label: 'Last name', type: 'text', req: 1 },
    { k: 's_dob', label: 'Date of birth', type: 'date', past: 1 },
    { k: 's_abode', label: 'Right to Abode', type: 'yesno' },
    { k: 's_pob', label: 'Place of birth', type: 'text' },
    { k: 's_address', label: 'Home address', type: 'text', req: 1, w: 3 },
    { k: 's_ethnicity', label: 'Ethnicity', type: 'text' },
    { k: 's_nationality', label: 'Nationality', type: 'text' },
    { k: 's_langs', label: 'Your spoken language(s)', type: 'text' },
    { k: 's_phone', label: 'Phone', type: 'tel', req: 1 },
    { k: 's_email', label: 'Email', type: 'email' },
    { k: 's_since', label: 'Permanent USA residence since', type: 'text', ph: 'Year or date' },
    { k: 's_residency', label: 'Residency after admission', type: 'select', opts: ['Off-Campus Hostel', 'Home'] }
  ] },
  { id: 'parent', title: 'Parent/Guardian Information', fields: [
    { k: 'p_first', label: 'First name', type: 'text' },
    { k: 'p_middle', label: 'Middle name', type: 'text' },
    { k: 'p_last', label: 'Last name', type: 'text' },
    { k: 'p_relation', label: 'Relation to applicant', type: 'select', opts: ['Father', 'Mother', 'Guardian'] },
    { k: 'p_dob', label: 'Date of birth', type: 'date', past: 1 },
    { k: 'p_pob', label: 'Place of birth', type: 'text' },
    { k: 'p_address', label: 'Home address', type: 'text', w: 3 },
    { k: 'p_nationality', label: 'Nationality', type: 'text' },
    { k: 'p_occupation', label: 'Occupation', type: 'text' },
    { k: 'p_phone', label: 'Phone', type: 'tel' },
    { k: 'p_email', label: 'Email', type: 'email', w: 2 }
  ] },
  { id: 'academic', title: 'Academic Information', fields: [
    { k: 'a_school', label: 'School name', type: 'text', w: 2 },
    { k: 'a_type', label: 'Type of school', type: 'select', opts: ['Public', 'Private', 'Home-school', 'Other'] },
    { k: 'a_start', label: 'Start date', type: 'date' },
    { k: 'a_grad', label: 'Date of graduation', type: 'date' },
    { k: 'a_enrolled', label: 'Are you currently enrolled in school or college?', type: 'yesno' },
    { k: 'a_year', label: 'If yes, what school year?', type: 'text', show: { k: 'a_enrolled', eq: 'Yes' } },
    { k: 'a_address', label: 'School or college address', type: 'text', w: 3 }
  ] },
  { id: 'islamic', title: 'Islamic Education Information', fields: [
    { k: 'i_madrasa', label: 'Name of Madarsa last attended', type: 'text', w: 2 },
    { k: 'i_type', label: 'Type of Madarsa', type: 'select', opts: ['Quran Class', 'Sunday School', 'Alim Class', 'Other'] },
    { k: 'i_address', label: 'Madarsa address', type: 'text', w: 2 },
    { k: 'i_phone', label: 'Madarsa phone', type: 'tel' },
    { k: 'i_nazra', label: 'Have you completed reciting (Nazra) the whole Quran?', type: 'yesno', w: 3 },
    { k: 'i_nazra_much', label: 'If no, how much did you complete?', type: 'text', w: 3, show: { k: 'i_nazra', eq: 'No' } },
    { k: 'i_hifz', label: 'Have you completely memorized the Quran?', type: 'yesno', w: 3 },
    { k: 'i_hifz_year', label: 'If yes, what year did you finish in?', type: 'text', show: { k: 'i_hifz', eq: 'Yes' } },
    { k: 'i_part', label: 'Have you memorized (Hifz) any part of the Quran?', type: 'yesno', w: 3, show: { k: 'i_hifz', eq: ['No', ''] } },
    { k: 'i_part_much', label: 'If yes, how much did you memorize?', type: 'text', w: 3, show: { k: 'i_part', eq: 'Yes' } },
    { k: 'i_alim', label: 'Have you joined an Alim course before?', type: 'yesno', w: 3 },
    { k: 'i_books', label: 'Write down the books you have read or the level you achieved', type: 'textarea', w: 3, show: { k: 'i_alim', eq: 'Yes' } },
    { k: 'i_duration', label: 'Duration attended', type: 'text', show: { k: 'i_alim', eq: 'Yes' } }
  ] },
  { id: 'emergency', title: 'Emergency Contact Information', note: 'Name, relation and phone number for each.', fields: [
    { k: 'e_1', label: 'Emergency contact 1', type: 'text', w: 3 },
    { k: 'e_2', label: 'Emergency contact 2', type: 'text', w: 3 },
    { k: 'e_3', label: 'Emergency contact 3', type: 'text', w: 3 }
  ] },
  { id: 'discipline', title: 'Discipline Information', fields: [
    { k: 'd_convict', label: 'Other than traffic offences, has the applicant been convicted of any misdemeanor or felony?', type: 'yesno', w: 3, flag: 1 },
    { k: 'd_group', label: 'Has the applicant had any involvement with a terrorist or anarchic group?', type: 'yesno', w: 3, flag: 1 },
    { k: 'd_school', label: 'Has the applicant ever been placed on probation, suspended, removed or expelled from any previous school?', type: 'yesno', w: 3, flag: 1 },
    { k: 'd_details', label: 'Full details, an explanation and the approximate date of each incident', type: 'textarea', w: 3, req: 1,
      show: { any: ['d_convict', 'd_group', 'd_school'], eq: 'Yes' }, note: 'You can also attach a letter under Documents.' }
  ] },
  { id: 'medical', title: 'Medical Information', fields: [
    { k: 'm_ill', label: 'Does the applicant have any serious illness or injuries (past or present)?', type: 'yesno', w: 3 },
    { k: 'm_ill_d', label: 'Please give details', type: 'textarea', w: 3, show: { k: 'm_ill', eq: 'Yes' } },
    { k: 'm_allergy', label: 'Does the applicant have any known allergies?', type: 'yesno', w: 3 },
    { k: 'm_allergy_d', label: 'Please give details', type: 'textarea', w: 3, show: { k: 'm_allergy', eq: 'Yes' } },
    { k: 'm_cond', label: 'Does the applicant have a medical condition such as Cancer, Diabetes, or Blood Pressure?', type: 'yesno', w: 3 },
    { k: 'm_cond_d', label: 'Please give details, including any prescribed medication and how often it is taken', type: 'textarea', w: 3, show: { k: 'm_cond', eq: 'Yes' } },
    { k: 'm_special', label: 'Does the applicant have any special needs?', type: 'yesno', w: 3 },
    { k: 'm_special_d', label: 'Please give details', type: 'textarea', w: 3, show: { k: 'm_special', eq: 'Yes' } },
    { k: 'm_ins', label: 'Health insurance', type: 'yesno' },
    { k: 'm_ins_co', label: 'Insurance company\'s name', type: 'text', show: { k: 'm_ins', eq: 'Yes' } },
    { k: 'm_ins_no', label: 'Insurance policy number', type: 'text', show: { k: 'm_ins', eq: 'Yes' } }
  ] },
  { id: 'documents', title: 'Documents', docs: 1, note: 'Applications are only processed once every document has been received. Each file can be a PDF or a photo (JPG or PNG). Photos are made smaller before they are sent. If you cannot attach a document here, bring or send it to your campus office.' },
  { id: 'authorization', title: 'Authorization', fields: [
    { k: 'c_cctv', label: 'I understand that I may be recorded on the CCTV for safety and security purposes.', type: 'check', w: 3 },
    { k: 'c_photo', label: 'I understand that I may be photographed and/or videoed for track learning, displays, website, publications and electronic media.', type: 'check', w: 3 },
    { k: 'c_true', label: 'I confirm that all information in this application (including any supplemental information) is factually true and honestly presented.', type: 'check', w: 3 },
    { k: 'sig_app', label: 'Signature of applicant (type your full name)', type: 'sign' },
    { k: 'sig_app_name', label: 'Print name of applicant', type: 'text' },
    { k: 'sig_app_date', label: 'Date', type: 'date', today: 1 },
    { k: 'sig_par', label: 'Signature of parent/guardian (type full name)', type: 'sign' },
    { k: 'sig_par_name', label: 'Print name of parent/guardian', type: 'text' },
    { k: 'sig_par_date', label: 'Date', type: 'date', today: 1 },
    { k: 'c_terms', label: 'I accept the terms and conditions, including the admission requirements and guidelines.', type: 'check', req: 1, w: 3 }
  ] }
];

export const FIELDS = [];
SECTIONS.forEach((s) => (s.fields || []).forEach((f) => FIELDS.push(f)));
export const BY_KEY = {}; FIELDS.forEach((f) => { BY_KEY[f.k] = f; });

/** Whether a field is in play for these answers (a hidden follow-up question is neither asked nor kept). */
export function shown(f, a) {
  const s = f.show; if (!s) return true;
  const eq = [].concat(s.eq), val = (k) => String(a[k] || '');
  if (s.any) return s.any.some((k) => eq.indexOf(val(k)) > -1);
  if (BY_KEY[s.k] && !shown(BY_KEY[s.k], a)) return false;
  return eq.indexOf(val(s.k)) > -1;
}
