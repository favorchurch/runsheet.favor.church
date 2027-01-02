import type { GuideSource } from './kernel/app-mcp';

/**
 * The guides people's assistants read: `runsheet_guide` lists them and gives one by its name. A guide shows to whoever
 * sees every tool it names, and the app does not start when one names a tool that is not there (`checkGuides`). They say
 * what is true today: the tools only read, so no guide describes a change as possible here.
 */
const guide = (name: string, tools: string, description: string, text: string): GuideSource => ({
  path: `mcp-guides/${name}/SKILL.md`,
  text: `---\nname: ${name}\ndescription: ${description}\ntools: [${tools}]\n---\n\n${text}`,
});

export const GUIDES: GuideSource[] = [
  guide(
    'runsheet-basics',
    'runsheet_me, runsheet_services, runsheet_order, runsheet_service_details, runsheet_songs',
    'What a service, activity, section, team view and Global service are, which clock a time is on, and how to find an id. Read it first.',
    `# Runsheet basics

## The words

- Service: one gathering on one date and time. Its runsheet is the order of what happens.
- Activity: one line of the runsheet, with a planned start and a length. In the tools its id is the segmentId.
- Section: a heading over several activities. It takes no time of its own. It may have a set end or length.
- Team notes: what one team needs for an activity. The teams are band, screens, broadcast, lighting and audio. Platform means the people on stage.
- Key roles: the people who run the service, such as the Service Director.
- Global service: one service for every campus, planned in Manila time.
- Template: the starting point of a new service. It is not a service.

## Finding a service

1. runsheet_services lists today and what comes after. Give a campus, a kind, a day or words to narrow it. Events that have no runsheet yet stand apart: they take place, so name them and say that their runsheet is not there yet.
2. Take the serviceId in the brackets. Never guess one.
3. runsheet_order gives the times. runsheet_service_details gives everything, or one team with view.

A song has a key in the library, which runsheet_songs gives. The key for one service often stands in the title of the activity, for example "(Eb)". That one counts for the day.

## Clocks

A time is on the clock of the service's own campus. runsheet_services shows a Global service on the clock of the person's campus and gives Manila's time beside it. The other tools give it in Manila time.

## When something is missing

The answers hold what the app shows the same person. Kids and Grow services show only to their teams. Earlier services show only to people who may edit them. So say that it may be outside what they can see, and not that it does not exist. runsheet_me tells what they can see and edit.

"Could not be read just now" is not the same as none. Say so, and try again later.

These tools only read. To change something, use Runsheet itself.
`,
  ),
  guide(
    'runsheet-service-day',
    'runsheet_services, runsheet_order, runsheet_service_details, runsheet_changes',
    'For the day itself: what is on now, what follows, what changed, and what a plan cannot tell.',
    `# On the day of a service

1. runsheet_services with when "now" gives what is live. With when "today" it gives the whole day.
2. runsheet_order marks the activity that is on now. Give its segmentId to learn what follows.
3. runsheet_service_details with a view gives one team its notes, for example view lighting.
4. runsheet_changes tells whether anything changed since this person last looked, and who changed what. The full history shows to people who may edit the service.

## Before you answer

- "Now" is worked out from the planned times. Nobody presses a button when an activity starts. If the service runs late, the plan does not know. Say "by the plan".
- Ask again before each answer about now. An answer of ten minutes ago is old.
- An activity of 0 minutes happens inside the one before it or beside it. Songs are often written this way.
- When a section has a set end, what follows it starts at that end, even when its activities add up to more.
`,
  ),
  guide(
    'runsheet-compare-services',
    'runsheet_services, runsheet_compare, runsheet_changes',
    'How to compare services of one day or of different weeks, and what the marks in the answer mean.',
    `# Comparing services

runsheet_compare with one serviceId compares it with the other services of that campus and day. Give up to three others in "with" for another day.

Only what differs is in the answer. Start times are never compared, because services start at different times.

## The marks

- Differs: the activity is in both, and something in it is not the same.
- Only in, Not in: one service does not have it.
- Moved: it is in both, at another place in the order.
- Likely the same: the titles are only partly alike. Check before you say that it is the same activity.

"Can take changes" lists the services that this person may edit and that Runsheet can copy changes to. That is done on the page. runsheet_changes tells who made a difference, and when.
`,
  ),
  guide(
    'runsheet-my-roster',
    'runsheet_my_roster',
    'How to read own assignments, what still needs an answer, and where to accept or decline.',
    `# My roster

runsheet_my_roster lists where and when the person serves, across all their teams.

- Waiting for an answer: the team asked, and the person has not answered yet.
- Accepted: they said yes.
- Declined: they said no, with the reason if they gave one.

For what still needs an answer, ask with status needs-response. For what they served before, give a from date in the past.

An assignment with a serviceId has a runsheet that they can open. Without one there is no runsheet yet, or it is not theirs to see.

Accepting and declining is on the Roster page of Runsheet. Do not say that it was done here.
`,
  ),
  guide(
    'runsheet-team-roster',
    'runsheet_me, runsheet_team_roster, runsheet_people_search, runsheet_service_details',
    'For people who lead or serve in a team, and staff: positions, gaps, who answered, and who is free. Also the key roles of a service.',
    `# The roster of a team

1. runsheet_team_roster without a teamId lists the teams this person may read. runsheet_me shows which they lead.
2. With a teamId it gives the services of the next four weeks. Ask for at most eight weeks.
3. gapsOnly gives only what is open.

## Gaps

A gap is a position with nobody in it, or where everybody declined. Someone who has not answered yet is no gap, but it is not sure either. Name both when somebody asks whether a service is covered.

## Finding somebody

A team leader can ask runsheet_people_search with the teamId, positionId, scheduleId and date of a gap. It gives the members of that team, who cannot serve that day, and who already serves elsewhere at that time. The page also finds guests from other teams.

## Key roles

runsheet_service_details shows who holds the key roles of a service. Editors can ask runsheet_people_search with serviceId and keyRole for the members of the team behind a role.

Rostering, asking and removing people is done on the page. Nothing here sends a message to anybody.
`,
  ),
  guide(
    'runsheet-new-services',
    'runsheet_services, runsheet_planning_options',
    'What to look up before a new service is made: events without a runsheet, templates, times in Rock and suggestions.',
    `# Before a new service

1. runsheet_services with withoutRunsheet lists the upcoming events that have no runsheet yet.
2. runsheet_planning_options with about new_service tells for which campus and type this person may start one.
3. With about templates it lists the templates, for people who may start a service. The default of a type is used when nobody picks another.
4. With about times, a campus, a type and a date, it gives the times that Rock has on that date.
5. With about events it searches the events of a campus by words or date, so that nobody makes a second runsheet for the same event.
6. With about suggestions, editors see the events that somebody suggested and that wait for an answer.

Look for an existing runsheet first. Two runsheets for one service confuse every team.

The service itself is made in Runsheet, with New service.
`,
  ),
];
