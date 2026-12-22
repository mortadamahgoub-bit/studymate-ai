// Official paper timings and marks, taken from the current Cambridge syllabuses and Pearson Edexcel specifications.
// Key: board-level-code (matches the subject picker). m: pattern for the question-paper file names of that paper.
window.PAPERS = {
 // ---------- Cambridge IGCSE (syllabuses for 2025-2028) ----------
 "cambridge-igcse-0625": [
  { p: "Paper 1: Multiple Choice (Core)", min: 45, marks: 40, m: "^0625_[msw]\\d\\d_qp_1\\d" },
  { p: "Paper 2: Multiple Choice (Extended)", min: 45, marks: 40, m: "^0625_[msw]\\d\\d_qp_2\\d" },
  { p: "Paper 3: Theory (Core)", min: 75, marks: 80, m: "^0625_[msw]\\d\\d_qp_3\\d" },
  { p: "Paper 4: Theory (Extended)", min: 75, marks: 80, m: "^0625_[msw]\\d\\d_qp_4\\d" },
  { p: "Paper 5: Practical Test", min: 75, marks: 40, m: "^0625_[msw]\\d\\d_qp_5\\d" },
  { p: "Paper 6: Alternative to Practical", min: 60, marks: 40, m: "^0625_[msw]\\d\\d_qp_6\\d" }],
 "cambridge-igcse-0620": [
  { p: "Paper 1: Multiple Choice (Core)", min: 45, marks: 40, m: "^0620_[msw]\\d\\d_qp_1\\d" },
  { p: "Paper 2: Multiple Choice (Extended)", min: 45, marks: 40, m: "^0620_[msw]\\d\\d_qp_2\\d" },
  { p: "Paper 3: Theory (Core)", min: 75, marks: 80, m: "^0620_[msw]\\d\\d_qp_3\\d" },
  { p: "Paper 4: Theory (Extended)", min: 75, marks: 80, m: "^0620_[msw]\\d\\d_qp_4\\d" },
  { p: "Paper 5: Practical Test", min: 75, marks: 40, m: "^0620_[msw]\\d\\d_qp_5\\d" },
  { p: "Paper 6: Alternative to Practical", min: 60, marks: 40, m: "^0620_[msw]\\d\\d_qp_6\\d" }],
 "cambridge-igcse-0610": [
  { p: "Paper 1: Multiple Choice (Core)", min: 45, marks: 40, m: "^0610_[msw]\\d\\d_qp_1\\d" },
  { p: "Paper 2: Multiple Choice (Extended)", min: 45, marks: 40, m: "^0610_[msw]\\d\\d_qp_2\\d" },
  { p: "Paper 3: Theory (Core)", min: 75, marks: 80, m: "^0610_[msw]\\d\\d_qp_3\\d" },
  { p: "Paper 4: Theory (Extended)", min: 75, marks: 80, m: "^0610_[msw]\\d\\d_qp_4\\d" },
  { p: "Paper 5: Practical Test", min: 75, marks: 40, m: "^0610_[msw]\\d\\d_qp_5\\d" },
  { p: "Paper 6: Alternative to Practical", min: 60, marks: 40, m: "^0610_[msw]\\d\\d_qp_6\\d" }],
 "cambridge-igcse-0580": [
  { p: "Paper 1: Non-calculator (Core)", min: 90, marks: 80, m: "^0580_[msw]\\d\\d_qp_1\\d" },
  { p: "Paper 2: Non-calculator (Extended)", min: 120, marks: 100, m: "^0580_[msw]\\d\\d_qp_2\\d" },
  { p: "Paper 3: Calculator (Core)", min: 90, marks: 80, m: "^0580_[msw]\\d\\d_qp_3\\d" },
  { p: "Paper 4: Calculator (Extended)", min: 120, marks: 100, m: "^0580_[msw]\\d\\d_qp_4\\d" }],
 "cambridge-igcse-0500": [
  { p: "Paper 1: Reading", min: 120, marks: 80, m: "^0500_[msw]\\d\\d_qp_1\\d" },
  { p: "Paper 2: Directed Writing and Composition", min: 120, marks: 80, m: "^0500_[msw]\\d\\d_qp_2\\d" }],
 "cambridge-igcse-0510": [
  { p: "Paper 1: Reading and Writing", min: 120, marks: 60, m: "^0510_[msw]\\d\\d_qp_1\\d" },
  { p: "Paper 2: Listening (about 50 min, needs the recording)", min: 50, marks: 40, m: "^0510_[msw]\\d\\d_qp_2\\d" }],
 "cambridge-igcse-0417": [
  { p: "Paper 1: Theory", min: 90, marks: 80, m: "^0417_[msw]\\d\\d_qp_1\\d" },
  { p: "Paper 2: Document Production, Databases and Presentations (practical)", min: 135, marks: 70, m: "^0417_[msw]\\d\\d_qp_2\\d" },
  { p: "Paper 3: Spreadsheets and Website Authoring (practical)", min: 135, marks: 70, m: "^0417_[msw]\\d\\d_qp_3\\d" }],
 "cambridge-igcse-0478": [
  { p: "Paper 1: Computer Systems", min: 105, marks: 75, m: "^0478_[msw]\\d\\d_qp_1\\d" },
  { p: "Paper 2: Algorithms, Programming and Logic", min: 105, marks: 75, m: "^0478_[msw]\\d\\d_qp_2\\d" }],
 // ---------- Cambridge AS & A Level ----------
 "cambridge-alevel-9702": [
  { p: "Paper 1: Multiple Choice (AS)", min: 75, marks: 40, m: "^9702_[msw]\\d\\d_qp_1\\d" },
  { p: "Paper 2: AS Structured Questions", min: 75, marks: 60, m: "^9702_[msw]\\d\\d_qp_2\\d" },
  { p: "Paper 3: Advanced Practical Skills", min: 120, marks: 40, m: "^9702_[msw]\\d\\d_qp_3\\d" },
  { p: "Paper 4: A Level Structured Questions", min: 120, marks: 100, m: "^9702_[msw]\\d\\d_qp_4\\d" },
  { p: "Paper 5: Planning, Analysis and Evaluation", min: 75, marks: 30, m: "^9702_[msw]\\d\\d_qp_5\\d" }],
 "cambridge-alevel-9701": [
  { p: "Paper 1: Multiple Choice (AS)", min: 75, marks: 40, m: "^9701_[msw]\\d\\d_qp_1\\d" },
  { p: "Paper 2: AS Structured Questions", min: 75, marks: 60, m: "^9701_[msw]\\d\\d_qp_2\\d" },
  { p: "Paper 3: Advanced Practical Skills", min: 120, marks: 40, m: "^9701_[msw]\\d\\d_qp_3\\d" },
  { p: "Paper 4: A Level Structured Questions", min: 120, marks: 100, m: "^9701_[msw]\\d\\d_qp_4\\d" },
  { p: "Paper 5: Planning, Analysis and Evaluation", min: 75, marks: 30, m: "^9701_[msw]\\d\\d_qp_5\\d" }],
 "cambridge-alevel-9700": [
  { p: "Paper 1: Multiple Choice (AS)", min: 75, marks: 40, m: "^9700_[msw]\\d\\d_qp_1\\d" },
  { p: "Paper 2: AS Structured Questions", min: 75, marks: 60, m: "^9700_[msw]\\d\\d_qp_2\\d" },
  { p: "Paper 3: Advanced Practical Skills", min: 120, marks: 40, m: "^9700_[msw]\\d\\d_qp_3\\d" },
  { p: "Paper 4: A Level Structured Questions", min: 120, marks: 100, m: "^9700_[msw]\\d\\d_qp_4\\d" },
  { p: "Paper 5: Planning, Analysis and Evaluation", min: 75, marks: 30, m: "^9700_[msw]\\d\\d_qp_5\\d" }],
 "cambridge-alevel-9709": [
  { p: "Paper 1: Pure Mathematics 1", min: 110, marks: 75, m: "^9709_[msw]\\d\\d_qp_1\\d" },
  { p: "Paper 2: Pure Mathematics 2 (AS only)", min: 75, marks: 50, m: "^9709_[msw]\\d\\d_qp_2\\d" },
  { p: "Paper 3: Pure Mathematics 3", min: 110, marks: 75, m: "^9709_[msw]\\d\\d_qp_3\\d" },
  { p: "Paper 4: Mechanics", min: 75, marks: 50, m: "^9709_[msw]\\d\\d_qp_4\\d" },
  { p: "Paper 5: Probability & Statistics 1", min: 75, marks: 50, m: "^9709_[msw]\\d\\d_qp_5\\d" },
  { p: "Paper 6: Probability & Statistics 2", min: 75, marks: 50, m: "^9709_[msw]\\d\\d_qp_6\\d" }],
 // ---------- Pearson Edexcel International GCSE ----------
 "edexcel-igcse-4PH1": [
  { p: "Paper 1P", min: 120, marks: 110, m: "^4ph1[-_]1p[ra]?[-_]que" },
  { p: "Paper 2P", min: 75, marks: 70, m: "^4ph1[-_]2p[ra]?[-_]que" }],
 "edexcel-igcse-4CH1": [
  { p: "Paper 1C", min: 120, marks: 110, m: "^4ch1[-_]1c[ra]?[-_]que" },
  { p: "Paper 2C", min: 75, marks: 70, m: "^4ch1[-_]2c[ra]?[-_]que" }],
 "edexcel-igcse-4BI1": [
  { p: "Paper 1B", min: 120, marks: 110, m: "^4bi1[-_]1b[ra]?[-_]que" },
  { p: "Paper 2B", min: 75, marks: 70, m: "^4bi1[-_]2b[ra]?[-_]que" }],
 "edexcel-igcse-4MA1": [
  { p: "Paper 1F (Foundation)", min: 120, marks: 100, m: "^4ma1[-_]1f[ra]?[-_]que" },
  { p: "Paper 2F (Foundation)", min: 120, marks: 100, m: "^4ma1[-_]2f[ra]?[-_]que" },
  { p: "Paper 1H (Higher)", min: 120, marks: 100, m: "^4ma1[-_]1h[ra]?[-_]que" },
  { p: "Paper 2H (Higher)", min: 120, marks: 100, m: "^4ma1[-_]2h[ra]?[-_]que" }],
 "edexcel-igcse-4EA1": [
  { p: "Paper 1: Non-fiction Texts and Transactional Writing", min: 135, marks: 90, m: "^4ea1[-_]01[ra]?[-_]que" },
  { p: "Paper 2: Poetry and Prose Texts and Imaginative Writing", min: 90, marks: 60, m: "^4ea1[-_]02[ra]?[-_]que" }],
 "edexcel-igcse-4ES1": [
  { p: "Paper 1: Reading and Writing (2017 spec)", min: 120, marks: 100, m: "^4es[01][-_]01[ra]?[-_]que" },
  { p: "Paper 2: Listening (2017 spec, needs the recording)", min: 50, marks: 40, m: "^4es[01][-_]02[ra]?[-_]que" },
  { p: "Unit 1: Reading (2025 spec)", min: 60, marks: 50, m: "^4wes1[-_]01[-_]que" },
  { p: "Unit 3: Writing (2025 spec)", min: 75, marks: 50, m: "^4wes3[-_]01[-_]que" }],
 "edexcel-igcse-4IT1": [
  { p: "Paper 1: Written", min: 90, marks: 100, m: "^4it1[-_]01[ra]?[-_]que" },
  { p: "Paper 2: Practical", min: 180, marks: 100, m: "^4it1[-_]02[ra]?[-_]que" }],
 "edexcel-igcse-4CP0": [
  { p: "Paper 1: Principles of Computer Science", min: 120, marks: 80, m: "^4cp0[-_]0?1[ra]?[-_]que" },
  { p: "Paper 2: Application of Computational Thinking (on-screen)", min: 180, marks: 80, m: "^4cp0[-_]0?2[ra]?[-_]que" }],
 // ---------- Pearson Edexcel International A Level ----------
 "edexcel-ial-YPH11": [
  { p: "Unit 1: Mechanics and Materials (WPH11)", min: 90, marks: 80, m: "^wph11[-_]01[ra]?[-_]que" },
  { p: "Unit 2: Waves and Electricity (WPH12)", min: 90, marks: 80, m: "^wph12[-_]01[ra]?[-_]que" },
  { p: "Unit 3: Practical Skills I (WPH13)", min: 80, marks: 50, m: "^wph13[-_]01[ra]?[-_]que" },
  { p: "Unit 4: Further Mechanics, Fields and Particles (WPH14)", min: 105, marks: 90, m: "^wph14[-_]01[ra]?[-_]que" },
  { p: "Unit 5: Thermodynamics, Radiation, Oscillations and Cosmology (WPH15)", min: 105, marks: 90, m: "^wph15[-_]01[ra]?[-_]que" },
  { p: "Unit 6: Practical Skills II (WPH16)", min: 80, marks: 50, m: "^wph16[-_]01[ra]?[-_]que" }],
 "edexcel-ial-YCH11": [
  { p: "Unit 1: Structure, Bonding and Introduction to Organic Chemistry (WCH11)", min: 90, marks: 80, m: "^wch11[-_]01[ra]?[-_]que" },
  { p: "Unit 2: Energetics, Group Chemistry, Halogenoalkanes and Alcohols (WCH12)", min: 90, marks: 80, m: "^wch12[-_]01[ra]?[-_]que" },
  { p: "Unit 3: Practical Skills I (WCH13)", min: 80, marks: 50, m: "^wch13[-_]01[ra]?[-_]que" },
  { p: "Unit 4: Rates, Equilibria and Further Organic Chemistry (WCH14)", min: 105, marks: 90, m: "^wch14[-_]01[ra]?[-_]que" },
  { p: "Unit 5: Transition Metals and Organic Nitrogen Chemistry (WCH15)", min: 105, marks: 90, m: "^wch15[-_]01[ra]?[-_]que" },
  { p: "Unit 6: Practical Skills II (WCH16)", min: 80, marks: 50, m: "^wch16[-_]01[ra]?[-_]que" }],
 "edexcel-ial-YBI11": [
  { p: "Unit 1: Molecules, Diet, Transport and Health (WBI11)", min: 90, marks: 80, m: "^wbi11[-_]01[ra]?[-_]que" },
  { p: "Unit 2: Cells, Development, Biodiversity and Conservation (WBI12)", min: 90, marks: 80, m: "^wbi12[-_]01[ra]?[-_]que" },
  { p: "Unit 3: Practical Skills I (WBI13)", min: 80, marks: 50, m: "^wbi13[-_]01[ra]?[-_]que" },
  { p: "Unit 4: Energy, Environment, Microbiology and Immunity (WBI14)", min: 105, marks: 90, m: "^wbi14[-_]01[ra]?[-_]que" },
  { p: "Unit 5: Respiration, Internal Environment, Coordination and Gene Technology (WBI15)", min: 105, marks: 90, m: "^wbi15[-_]01[ra]?[-_]que" },
  { p: "Unit 6: Practical Skills II (WBI16)", min: 80, marks: 50, m: "^wbi16[-_]01[ra]?[-_]que" }],
 "edexcel-ial-YMA01": [
  { p: "Pure Mathematics 1 (WMA11)", min: 90, marks: 75, m: "^wma11[-_]01[ra]?[-_]que" },
  { p: "Pure Mathematics 2 (WMA12)", min: 90, marks: 75, m: "^wma12[-_]01[ra]?[-_]que" },
  { p: "Pure Mathematics 3 (WMA13)", min: 90, marks: 75, m: "^wma13[-_]01[ra]?[-_]que" },
  { p: "Pure Mathematics 4 (WMA14)", min: 90, marks: 75, m: "^wma14[-_]01[ra]?[-_]que" },
  { p: "Mechanics 1 (WME01)", min: 90, marks: 75, m: "^wme01[-_]01[ra]?[-_]que" },
  { p: "Mechanics 2 (WME02)", min: 90, marks: 75, m: "^wme02[-_]01[ra]?[-_]que" },
  { p: "Mechanics 3 (WME03)", min: 90, marks: 75, m: "^wme03[-_]01[ra]?[-_]que" },
  { p: "Statistics 1 (WST01)", min: 90, marks: 75, m: "^wst01[-_]01[ra]?[-_]que" },
  { p: "Statistics 2 (WST02)", min: 90, marks: 75, m: "^wst02[-_]01[ra]?[-_]que" },
  { p: "Statistics 3 (WST03)", min: 90, marks: 75, m: "^wst03[-_]01[ra]?[-_]que" },
  { p: "Decision Mathematics 1 (WDM11)", min: 90, marks: 75, m: "^wdm11[-_]01[ra]?[-_]que" }],
};
