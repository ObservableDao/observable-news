// SYNTHETIC labelled events (UK). Fictional reports of fictional events; real
// public bodies and places appear only as settings. No real person is named.
// Format: [id, section, family, what happened, reports, options]
//   report: [publisher code, 'DD HH:MM' (November 2026, UTC), headline, summary]
//   family: events that are easy to confuse with each other (hard negatives)
//   options.rev: { 'original headline': ['DD HH:MM', revised headline] } (a later headline at the same URL)
export const events = [
  ['storm-ilsa', 'uk', 'storms', 'Storm Ilsa: one storm crossing Scotland and northern England, 16 to 18 November, with its casualties, power cuts and clean-up', [
    ['ew', '16 06:40', 'Storm Ilsa brings 90mph gusts to Scotland as amber warnings take effect', 'The Met Office amber wind warning covers the Highlands and Aberdeenshire until midnight.'],
    ['sg', '16 07:50', 'Storm Ilsa brings 90mph gusts to Scotland as amber warnings take effect', 'The Met Office amber wind warning covers the Highlands and Aberdeenshire until midnight.'],
    ['nd', '16 07:15', 'Storm Ilsa live: gusts of 90mph hit Highlands, ferries cancelled', 'Follow the latest as the first named storm of the season arrives.'],
    ['st', '16 08:02', 'Ilsa Batters Scotland With Hurricane-Force Winds', ''],
    ['aw', '16 08:30', 'Scotland: Storm Ilsa disrupts rail, ferries', 'ScotRail suspended services north of Perth; CalMac cancelled most sailings.'],
    ['pp', '16 09:10', 'BLOWN AWAY: Ilsa rips roofs off as Scots hunker down', 'Trampolines and wheelie bins were seen flying in Inverness.'],
    ['sg', '16 11:45', 'Cumbria braced for Storm Ilsa overnight as warning extended south', 'The amber warning now covers Cumbria and Northumberland from 6pm.'],
    ['nd', '16 13:20', 'Storm Ilsa: two people killed by falling trees, police say', 'Police Scotland said a man and a woman died in separate incidents in Moray.'],
    ['tt', '16 14:05', 'Three dead as Storm Ilsa sweeps across Scotland', 'Emergency services confirmed three deaths, including a driver hit by a tree near Elgin.'],
    ['dd', '16 15:30', '150,000 homes without power after storm', 'Network operators said crews would work through the night to reconnect customers in Scotland and northern England.'],
    ['ne', '16 18:10', 'Night of chaos as Ilsa\'s winds reach the North East', 'Fallen trees closed the A1 near Alnwick.'],
    ['aw', '17 07:20', 'Ilsa: 40,000 still without power in north', 'Most customers had been reconnected overnight.'],
    ['nd', '17 09:00', 'Storm Ilsa clean-up begins as power restored to most homes', 'Councils in Moray and Highland opened rest centres for people still without heating.'],
    ['ph', '17 12:30', 'Why did Storm Ilsa cut off so many homes for so long?', ''],
  ], { rev: { 'Storm Ilsa: two people killed by falling trees, police say': ['16 16:00', 'Storm Ilsa: three people killed by falling trees, police say'] } }],
  ['storm-jago-named', 'uk', 'storms', 'A separate announcement: the Met Office names the next storm, Jago, due at the weekend', [
    ['ew', '18 15:05', 'Met Office names Storm Jago as heavy rain forecast for weekend', 'Yellow rain warnings cover Wales and south-west England on Saturday.'],
    ['sg', '18 16:20', 'Another storm on the way: Jago to bring flooding risk to Devon and Cornwall', 'It is the second named storm in a week.'],
    ['dd', '18 17:45', 'Days after Ilsa, forecasters name Storm Jago', 'Jago is expected to bring up to 80mm of rain to high ground.'],
  ]],
  ['coventry-stabbing', 'uk', 'coventry', 'A fatal stabbing in Coventry city centre and the arrest that night, with the victim named the next morning', [
    ['ew', '16 21:40', 'Man dies after stabbing in Coventry city centre', 'West Midlands Police were called to Corporation Street shortly after 8pm.'],
    ['sg', '16 22:30', 'Murder investigation launched after Coventry stabbing', 'A 24-year-old man was arrested near the scene.'],
    ['tt', '17 08:15', 'Coventry stabbing victim named as 19-year-old student', 'His family described him as kind and funny.'],
    ['nd', '17 09:40', 'Arrest after teenager killed in Coventry knife attack', 'Police said the arrested man remains in custody.'],
  ]],
  ['coventry-charge', 'uk', 'coventry', 'A new decision the next evening: prosecutors charge a man with the Coventry murder', [
    ['ew', '17 18:30', 'Man charged with murder after Coventry city centre stabbing', 'The Crown Prosecution Service authorised the charge on Tuesday evening.'],
    ['sg', '17 19:10', 'Coventry murder: 24-year-old to appear in court on Wednesday', 'He will appear before Coventry magistrates.'],
    ['aw', '17 19:45', 'Coventry: man, 24, charged over student death', 'He was remanded in custody.'],
  ]],
  ['leeds-warehouse-fire', 'uk', 'warehouse-fires', 'A large fire at a warehouse in Leeds', [
    ['ew', '17 10:20', 'Large fire at Leeds warehouse sends smoke across city', 'West Yorkshire Fire and Rescue sent 12 engines to the Stourton industrial estate.'],
    ['sg', '17 11:05', 'Residents told to keep windows shut as Leeds warehouse burns', 'Nobody is believed to have been hurt.'],
    ['nd', '17 13:30', 'Firefighters tackle huge blaze at Stourton industrial estate', 'The M621 was partly closed because of the smoke.'],
  ]],
  ['bristol-warehouse-fire', 'uk', 'warehouse-fires', 'A different warehouse fire the same day, in Bristol', [
    ['ew', '17 15:50', 'Warehouse fire in Bristol: eight engines at the scene', 'Avon Fire and Rescue said the blaze at Avonmouth was under control by early evening.'],
    ['dd', '17 17:10', 'Avonmouth blaze sends plume of black smoke over Bristol', 'Residents in Shirehampton were told to close windows.'],
  ]],
  ['train-drivers-strike', 'uk', 'strikes', 'A train drivers\' union announces strike dates for December', [
    ['ew', '18 10:00', 'Train drivers announce three days of strikes in December', 'The union said walkouts at 14 operators would take place on 8, 10 and 12 December.'],
    ['ne', '18 17:30', 'Train drivers announce three days of strikes in December', 'Walkouts at 14 operators are planned for 8, 10 and 12 December.'],
    ['dd', '18 10:40', 'Rail passengers face Christmas disruption as drivers set strike dates', 'Talks over pay broke down last week.'],
    ['st', '18 11:20', 'Rail Strikes Set For December As Pay Row Deepens', ''],
    ['pp', '18 12:00', 'OFF THE RAILS: drivers\' walkout to wreck Christmas getaway', 'Millions of travellers will be hit.'],
    ['tt', '18 14:30', '"We have no choice": drivers\' leader defends December walkouts', 'The union said its members had not had a pay rise in two years.'],
  ]],
  ['manchester-bus-strike-vote', 'uk', 'strikes', 'A separate vote the same day: Manchester bus drivers back strike action', [
    ['sg', '18 16:00', 'Manchester bus drivers vote to strike over pay', 'Ninety per cent of those voting backed action at two depots.'],
    ['ne', '18 18:20', 'Bus strike threat for Greater Manchester after ballot', 'No dates have been set.'],
  ]],
  ['merseyside-bus-strike-vote', 'uk', 'strikes', 'Later the same day, a different vote in a different city: Merseyside bus drivers back strikes', [
    ['ew', '18 19:00', 'Merseyside bus drivers vote to strike over pay', 'The vote covers drivers at three Liverpool depots.'],
    ['nd', '18 20:10', 'Liverpool bus drivers back walkout in pay dispute', 'Talks are due next week.'],
  ]],
  ['nhs-waiting-list-figures', 'uk', 'nhs', 'The monthly NHS England waiting-list statistics for September, published on 19 November', [
    ['ew', '19 09:30', 'NHS waiting list falls to 7.4 million in September', 'It is the third consecutive monthly fall, figures from NHS England show.'],
    ['dd', '19 09:55', 'Hospital waiting list shrinks again but A&E delays worsen', 'The number of patients waiting more than 12 hours in A&E rose to 49,000.'],
    ['tt', '19 10:30', 'Waiting lists down for third month as hospitals clear backlog', 'Ministers said the fall showed the plan was working.'],
    ['st', '19 11:15', 'NHS Backlog Falls To 7.4m', ''],
  ]],
  ['nhs-winter-plan', 'uk', 'nhs', 'A separate announcement the same afternoon: the government\'s NHS winter funding plan', [
    ['go', '19 14:00', 'Government announces £250 million to help hospitals through winter', 'The funding will open 1,000 extra beds and expand virtual wards.'],
    ['dd', '19 14:40', 'Extra £250m for NHS winter pressures as flu cases climb', 'Health leaders said the money came late.'],
    ['ne', '19 17:30', 'Hospitals get winter cash boost of £250m', 'The money will be shared across all regions in England.'],
  ]],
  ['gatwick-drone', 'uk', null, 'Gatwick suspends flights for an hour after drone sightings', [
    ['ew', '20 06:50', 'Flights suspended at Gatwick after drone sightings', 'The runway was closed for about an hour from 05:40.'],
    ['nd', '20 07:30', 'Gatwick: dozens of flights diverted as drone closes runway', 'Sussex Police said officers were searching the area.'],
    ['ph', '20 09:00', 'How can a single drone still shut down a major airport?', ''],
  ]],
  ['free-school-meals', 'uk', null, 'Councils extend holiday free school meals', [
    ['sg', '16 12:00', 'Councils to extend free school meals through Christmas holidays', 'Twelve councils in the North East have agreed to fund vouchers.'],
    ['ne', '16 17:40', 'Holiday food vouchers for 40,000 children in region', 'Families will receive £15 a week per child.'],
  ]],
  ['avonmere-sewage-fine', 'uk', null, 'A fictional water company is fined for sewage spills', [
    ['ew', '18 12:30', 'Avonmere Water fined £11m over illegal sewage spills', 'The Environment Agency brought the prosecution after spills into the River Wye.'],
    ['dd', '18 13:50', 'Record fine for water firm that polluted the Wye', 'The judge said the company had put profit before the river.'],
  ]],
  ['prison-early-release', 'uk', null, 'A second tranche of early prison releases begins', [
    ['tt', '17 07:00', 'Hundreds more prisoners freed early as jails reach capacity', 'About 1,100 inmates are being released this week.'],
    ['nd', '17 08:20', 'Second wave of early releases begins at prisons in England and Wales', 'The scheme applies to some sentences of under four years.'],
  ]],
  ['rail-fares-rise', 'uk', null, 'The annual rail fares rise for March is announced', [
    ['go', '19 11:00', 'Regulated rail fares to rise by 4.1% from March', 'The increase is below the July retail prices index.'],
    ['pp', '19 12:10', 'FARE ENOUGH? Commuters hit with 4.1% ticket rise', 'Season tickets will cost hundreds of pounds more.'],
  ]],
  // Single-source events
  ['libraries-winter-hours', 'uk', null, 'Single report: libraries extend winter hours', [['sg', '16 08:30', 'Libraries extend winter opening hours in twelve towns', 'The extra hours run until March.']]],
  ['pothole-fund', 'uk', null, 'Single report: pothole funding allocations', [['go', '16 10:00', 'Councils allocated £500 million for pothole repairs', 'Allocations are based on road length.']]],
  ['tyne-footbridge', 'uk', null, 'Single report: a footbridge closes', [['ne', '16 16:10', 'Tyne footbridge closed after inspection finds corrosion', 'Pedestrians face a two-mile detour.']]],
  ['housing-starts', 'uk', null, 'Single report: quarterly housing statistics', [['go', '17 09:30', 'House building starts rose 6% in the third quarter', 'Completions were broadly flat.']]],
  ['edinburgh-tram', 'uk', null, 'Single report: tram extension consultation', [['sg', '17 12:15', 'Edinburgh tram extension to Granton goes out to consultation', 'The route would add eight stops.']]],
  ['scottish-ferry-delay', 'uk', null, 'Single report: ferry delivery delayed', [['aw', '18 09:10', 'New Scottish ferry delayed again, now due in spring', 'It is the fourth delay.']]],
  ['school-phones', 'uk', null, 'Single report: guidance on phones in schools', [['tt', '18 07:30', 'Schools told to keep phones in lockers all day', 'The guidance is not statutory.']]],
  ['badger-cull', 'uk', null, 'Single report: a farming policy change', [['dd', '19 08:00', 'Badger cull to end in England by 2029', 'Vaccination will replace culling.']]],
  ['cardiff-stadium', 'uk', null, 'Single report: stadium plans', [['sg', '19 15:20', 'Cardiff arena plans approved despite traffic concerns', 'The 15,000-seat venue is due to open in 2029.']]],
  ['peak-district-rescue', 'uk', null, 'Single report: a mountain rescue', [['ne', '19 19:00', 'Walkers rescued from Kinder Scout after getting lost in fog', 'Mountain rescue teams found the pair after three hours.']]],
  ['bin-collections', 'uk', null, 'Single report: a council changes bin collections', [['sg', '20 08:40', 'Bin collections to move to every three weeks in Somerset', 'Food waste will still be collected weekly.']]],
  ['heritage-pub', 'uk', null, 'Single report: a listed pub reopens', [['nd', '20 11:30', 'Grade II-listed pub saved by villagers reopens its doors', 'More than 300 residents bought shares.']]],
  ['police-recruitment', 'uk', null, 'Single report: police recruitment figures', [['tt', '20 13:00', 'Police forces miss recruitment target by 2,000 officers', 'Ten forces shrank over the year.']]],
  ['canal-reopens', 'uk', null, 'Single report: a canal reopens after repairs', [['sg', '20 15:10', 'Leeds and Liverpool canal reopens after breach repairs', 'The stretch near Wigan had been closed since August.']]],
];
