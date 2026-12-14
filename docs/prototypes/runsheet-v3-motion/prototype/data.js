// Fictional fixtures. No real volunteer data. Prototype clock is fixed so renders are reproducible.
const TODAY = '2026-12-13'; // Sunday
const PEOPLE = {
  mara:{name:'Mara Santos', initials:'MS'}, paolo:{name:'Paolo Reyes', initials:'PR'}, bea:{name:'Bea Villanueva', initials:'BV'},
  jun:{name:'Jun Dela Cruz', initials:'JD'}, dan:{name:'Dan Whitaker', initials:'DW'}, noel:{name:'Ptr. Noel Aquino', initials:'NA'},
  ana:{name:'Ana Lopez', initials:'AL'}, carlo:{name:'Carlo Mendoza', initials:'CM'}, liza:{name:'Liza Ramos', initials:'LR'},
  hannah:{name:'Hannah Lim', initials:'HL'}, migs:{name:'Migs Fernandez', initials:'MF'}, tess:{name:'Tess Navarro-Villaseñor', initials:'TN'},
};
const PERSONAS = {
  both:{id:'both', person:'mara', campus:'Manila', campuses:['Manila','Brisbane'], canEdit:true, serves:true, label:'Planner who also serves', access:'Can edit Manila and Brisbane runsheets'},
  planner:{id:'planner', person:'dan', campus:'Brisbane', campuses:['Brisbane'], canEdit:true, serves:false, label:'Planner, no assignments', access:'Can edit Brisbane runsheets'},
  volunteer:{id:'volunteer', person:'bea', campus:'Manila', campuses:['Manila'], canEdit:false, serves:true, label:'Volunteer', access:'Can view runsheets for services you serve in'},
  viewer:{id:'viewer', person:'jun', campus:'Manila', campuses:['Manila'], canEdit:false, serves:false, label:'View only', access:'Can view Manila runsheets'},
};
const LENSES = [
  {id:'all', label:'All'}, {id:'platform', label:'Platform', field:'platform'}, {id:'band', label:'Band', field:'band'},
  {id:'screens', label:'Screens', field:'screens'}, {id:'broadcast', label:'Broadcast', field:'broadcast'},
  {id:'lighting', label:'Lighting', field:'lighting'}, {id:'audio', label:'Audio', field:'audio'},
];
const FIELD_LABELS = {platform:'Platform', band:'Main instrument', screens:'LED / Live screens', broadcast:'Overlay / Broadcast', lighting:'Lighting', audio:'Audio'};
const SONGS = {
  s1:{title:'Morning Mercies', artist:'Favor Worship', key:'G', bpm:128, time:'4/4', ccli:'7214506', sections:[['Verse 1','New every morning, steady as the dawn\nYour kindness meets me where I am'],['Chorus','Morning mercies, carry me\nMorning mercies, I am free'],['Bridge','Great is Your faithfulness\nGreat is Your faithfulness to me']], sheets:['Chord chart (G)','Lead sheet']},
  s2:{title:'Higher Than the Hills', artist:'Favor Worship', key:'A', bpm:134, time:'4/4', ccli:'7198233', sections:[['Verse 1','I lift my eyes beyond the ridge line'],['Chorus','Higher than the hills, deeper than the sea']], sheets:['Chord chart (A)']},
  s3:{title:'Alive in Us', artist:'North Harbour Music', key:'B', bpm:140, time:'4/4', ccli:'7240018', sections:[['Chorus','You are alive in us']], sheets:['Chord chart (B)']},
  s4:{title:'Steadfast', artist:'Favor Worship', key:'D', bpm:68, time:'6/8', ccli:'7177412', sections:[['Verse 1','When the night is long and I cannot see'],['Chorus','You are steadfast, You remain']], sheets:['Chord chart (D)','Vocal parts']},
  s5:{title:'Anchor of My Soul', artist:'Elm Street Collective', key:'E', bpm:72, time:'4/4', ccli:'7205561', sections:[['Verse 1','Through the wind and through the wave']], sheets:['Chord chart (E)']},
  s6:{title:'Even Here', artist:'Favor Worship', key:'C', bpm:64, time:'4/4', ccli:'7251190', sections:[['Verse 1','Even here, You are near']], sheets:['Chord chart (C)']},
};
function act(id, title, dur, o){ return Object.assign({id, title, dur, people:[], detail:'', band:'', screens:'', broadcast:'', lighting:'', audio:'', songs:[]}, o||{}); }
function sundayPlan(){ return [
  act('a1','Runsheet Huddle',10,{people:['mara'], detail:'Service Producer walks the full flow with all team heads at the tech booth.'}),
  act('a2','All-In Huddle',15,{people:['paolo'], detail:'Vision, prayer and reminders. Everyone in the main auditorium.', audio:'Handheld 1 for huddle lead'}),
  act('a3','All Teams Prep, Doors Open',5,{detail:'Final checks. Hosts to stations.', lighting:'House lights 80%', audio:'Walk-in playlist at low level'}),
  act('a4','Doors Open',26,{screens:'Welcome loop', broadcast:'Holding slate', lighting:'Warm wash, house 80%', audio:'Walk-in playlist'}),
  act('a5','Pre-roll Starts',4,{screens:'Countdown video (4:00)', broadcast:'Countdown, stream goes live', lighting:'House to 30% at 1:00', audio:'Video playback'}),
  act('a6','Fast Songs',15,{people:['ana','carlo'], songs:['s1','s2','s3'], band:'Electric guitar lead, full band', screens:'Lyrics, IMAG wide', broadcast:'Lyrics lower third', lighting:'High energy looks, haze on', audio:'Full band mix'}),
  act('a7','MC1',3,{people:['liza'], detail:'Welcome and invite for prayer.', band:'Keys pad in G', screens:'Welcome slide', broadcast:'Name super: Liza Ramos', lighting:'Front wash only', audio:'Handheld 2'}),
  act('a8','Slow Songs',20,{people:['ana','hannah'], songs:['s4','s5','s6'], band:'Keys lead, acoustic guitar', screens:'Lyrics, IMAG close', broadcast:'Lyrics lower third', lighting:'Slow fades, blue and amber', audio:'Vocals forward, pads under'}),
  act('a9','MC2',5,{people:['migs'], detail:'<p>Pray out of worship</p><ul><li>Tithes and offerings</li><li>New people welcome</li><li><strong>Next steps:</strong> Grow Class starts 10 January</li></ul>', band:'Keys pad continues', screens:'Giving slide, then Next Steps slide', broadcast:'Giving QR lower third', lighting:'House to 50%', audio:'Handheld 2, pad under'}),
  act('a10','Just A Minute',1,{screens:'Just A Minute video (1:04)', broadcast:'Video', lighting:'House to 20%', audio:'Video playback'}),
  act('a11','Sermon',45,{people:['noel'], detail:'<p><strong>Rooted, part 3: Deep water.</strong> Scripture slides in ProPresenter folder "Rooted 3". Two video clips, cued by the preacher saying "let\'s watch".</p>', screens:'Sermon slides, IMAG', broadcast:'Scripture lower thirds, name super at start', lighting:'Preach look', audio:'Headset 1, backup handheld on lectern'}),
  act('a12','Ministry Time and Salvation Altar Call',15,{people:['noel','ana'], detail:'Band returns quietly at the preacher\'s cue. Prayer team to the front.', band:'Keys and acoustic, "Even Here" reprise in C', screens:'Response slide', broadcast:'Wide shot, no lyrics', lighting:'Slow fade to worship look', audio:'Headset 1 stays live'}),
  act('a13','Wrap-up and Announcements',2,{people:['liza'], detail:'Christmas Eve service times. Dismiss.', screens:'Christmas Eve slide', broadcast:'End slate after dismiss', lighting:'House to 100%', audio:'Handheld 2, walk-out playlist'}),
];}
const KEY_ROLES = [
  ['Service Director','paolo'],['Service Producer','mara'],['Assistant Service Producers',''],['Stage Manager Captain','carlo'],['Assistant Stage Managers','migs'],
  ['Music Director','hannah'],['Offstage Director','tess'],['Worship Leaders','ana'],['Host Core Cap','liza'],['Security Lead',''],
];
const SERVICES = [
  {id:'sun9', name:'Sunday Service', time:'9:00 AM', date:'2026-12-13', campus:'Manila', kind:'Sunday', start:8*60, venue:'Main Auditorium', rock:'linked', changed:true},
  {id:'sun11', name:'Sunday Service', time:'11:00 AM', date:'2026-12-13', campus:'Manila', kind:'Sunday', start:10*60+30, venue:'Main Auditorium', rock:'linked'},
  {id:'sun16', name:'Sunday Service', time:'4:00 PM', date:'2026-12-13', campus:'Manila', kind:'Sunday', start:15*60, venue:'Main Auditorium', rock:'linked'},
  {id:'kids13', name:'Kids Church', time:'9:00 AM', date:'2026-12-13', campus:'Manila', kind:'Kids', start:8*60+30, venue:'Kids Hall', rock:'linked', restricted:'Kids'},
  {id:'youth18', name:'Favor Youth Night', time:'7:00 PM', date:'2026-12-18', campus:'Manila', kind:'Youth', start:18*60, venue:'Level 2 Hall', rock:'linked', fresh:true},
  {id:'grow19', name:'Grow Class, Session 4', time:'2:00 PM', date:'2026-12-19', campus:'Manila', kind:'Grow', start:13*60+30, venue:'Room 3', rock:'linked', restricted:'Grow'},
  {id:'sun9b', name:'Sunday Service', time:'9:00 AM', date:'2026-12-20', campus:'Manila', kind:'Sunday', start:8*60, venue:'Main Auditorium', rock:'linked', unfilled:2},
  {id:'sun11b', name:'Sunday Service', time:'11:00 AM', date:'2026-12-20', campus:'Manila', kind:'Sunday', start:10*60+30, venue:'Main Auditorium', rock:'linked'},
  {id:'xmas', name:'Christmas Eve Candlelight Service', time:'6:00 PM', date:'2026-12-24', campus:'Manila', kind:'Other', start:17*60, venue:'Main Auditorium', rock:'unavailable'},
  {id:'bne13', name:'Sunday Service', time:'9:30 AM', date:'2026-12-13', campus:'Brisbane', kind:'Sunday', start:8*60+30, venue:'Kelvin Grove Hall', rock:'unlinked'},
  {id:'bne20', name:'Sunday Service', time:'9:30 AM', date:'2026-12-20', campus:'Brisbane', kind:'Sunday', start:8*60+30, venue:'Kelvin Grove Hall', rock:'unlinked'},
  {id:'old6', name:'Sunday Service', time:'9:00 AM', date:'2026-12-06', campus:'Manila', kind:'Sunday', start:8*60, venue:'Main Auditorium', rock:'linked', archived:true},
];
const TEMPLATES = [
  {id:'t1', name:'Sunday Service', campus:'Manila', type:'Sunday', def:true, count:18, updated:'2 Dec'},
  {id:'t2', name:'Youth Night', campus:'Manila', type:'Youth', def:true, count:11, updated:'14 Nov'},
  {id:'t3', name:'Sunday Service', campus:'Brisbane', type:'Sunday', def:true, count:15, updated:'28 Nov'},
];
// Personal Rock roster assignments, per persona. runsheet: service id when one exists; canView: authorized.
const ASSIGNMENTS = {
  volunteer:[
    {id:'r1', date:'2026-12-13', time:'9:00 AM', service:'Sunday Service', role:'FOH Engineer', team:'Audio', call:'7:30 AM', venue:'Main Auditorium', campus:'Manila', status:'confirmed', runsheet:'sun9', canView:true},
    {id:'r2', date:'2026-12-18', time:'7:00 PM', service:'Favor Youth Night', role:'Monitor Engineer', team:'Audio', call:'5:30 PM', venue:'Level 2 Hall', campus:'Manila', status:'pending', runsheet:null},
    {id:'r3', date:'2026-12-20', time:'11:00 AM', service:'Sunday Service', role:'FOH Engineer', team:'Audio', call:'9:30 AM', venue:'Main Auditorium', campus:'Manila', status:'pending', runsheet:'sun11b', canView:true},
    {id:'r4', date:'2026-12-24', time:'6:00 PM', service:'Christmas Eve Candlelight Service', role:'Audio Assistant, Wireless and Stage Patch', team:'Audio', call:'3:00 PM', venue:'Main Auditorium', campus:'Manila', status:'pending', runsheet:'xmas', canView:true, needsReason:true},
    {id:'r5', date:'2026-12-27', time:'9:00 AM', service:'Sunday Service', role:'FOH Engineer', team:'Audio', call:'7:30 AM', venue:'Main Auditorium', campus:'Manila', status:'declined', runsheet:null},
    {id:'r6', date:'2027-01-03', time:'9:00 AM', service:'Kids Church', role:'Kids Tech', team:'Kids Production', call:'8:00 AM', venue:'Kids Hall', campus:'Manila', status:'confirmed', runsheet:'kids13', canView:false},
    {id:'r7', date:'2027-01-10', time:'4:00 PM', service:'Sunday Service', role:'FOH Engineer', team:'Audio', call:'2:30 PM', venue:'Main Auditorium', campus:'Manila', status:'confirmed', runsheet:null},
  ],
  both:[
    {id:'m1', date:'2026-12-13', time:'9:00 AM', service:'Sunday Service', role:'Service Producer', team:'Production', call:'7:30 AM', venue:'Main Auditorium', campus:'Manila', status:'confirmed', runsheet:'sun9', canView:true},
    {id:'m2', date:'2026-12-20', time:'9:00 AM', service:'Sunday Service', role:'Service Producer', team:'Production', call:'7:30 AM', venue:'Main Auditorium', campus:'Manila', status:'pending', runsheet:'sun9b', canView:true},
    {id:'m3', date:'2026-12-24', time:'6:00 PM', service:'Christmas Eve Candlelight Service', role:'Assistant Service Producer', team:'Production', call:'3:00 PM', venue:'Main Auditorium', campus:'Manila', status:'confirmed', runsheet:'xmas', canView:true},
  ],
  planner:[], viewer:[],
};
const REVISIONS = [
  {id:'v41', when:'Today 7:48 AM', who:'paolo', what:'Sermon: duration 42 to 45 min. Later activities moved 3 min later.', current:true},
  {id:'v40', when:'Today 7:31 AM', who:'mara', what:'MC2: detail updated. Added "Next steps: Grow Class starts 10 January".'},
  {id:'v39', when:'Sat 12 Dec 9:14 PM', who:'hannah', what:'Slow Songs: replaced "Still Waters" with "Even Here". Key C.'},
  {id:'v38', when:'Sat 12 Dec 4:02 PM', who:'mara', what:'Moved Just A Minute before Sermon.'},
  {id:'v37', when:'Thu 10 Dec 6:40 PM', who:'mara', what:'Created from template "Sunday Service".'},
];
const CHANGES = { // since the viewer last opened sun9
  a11:{when:'12 min ago', who:'paolo', text:'Duration 42 min to 45 min'},
  a12:{when:'12 min ago', who:'paolo', text:'Starts 10:29 AM, was 10:26 AM', shift:true},
  a13:{when:'12 min ago', who:'paolo', text:'Starts 10:44 AM, was 10:41 AM', shift:true},
  a9:{when:'29 min ago', who:'mara', text:'Detail updated'},
};
