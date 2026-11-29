import { journeyRoute, participantJourney } from './journey.mjs';

const copy = {
  nb: {
    skip: 'Hopp til innhold', demo: 'Prototype med testdata. Ingen innsending, kontakt eller endring av konto.',
    example: 'Vis eksempel', overview: 'Oversikt', journey: 'Min reise', tasks: 'Oppgaver', help: 'Hjelp & SOS',
    hello: 'Din Camino', intro: 'Her finner du neste steg og det du trenger underveis.',
    now: 'Neste steg', action: 'Dette kan du gjøre nå', submitted: 'Alt gjort for nå!',
    submittedBody: 'Du har sendt inn VÍA-veikartet. VÍA-ansvarlig følger deg opp. Du trenger ikke gjøre noe mer akkurat nå.',
    quiet: 'Ingen oppgaver akkurat nå', quietBody: 'Se Min reise for praktisk informasjon om fasen du er i.',
    unknown: 'Statusen er ikke tilgjengelig', unknownBody: 'Når oppgavene er tilgjengelige, ser du neste steg her.',
    loading: 'Henter oppgavene', loadingBody: 'Neste steg vises når vi har oppdatert status.',
    closed: 'Veien videre er din.', closedBody: 'Du kan se tilbake på reisen og finne dokumentene dine.',
    closedContactBody: 'Dersom du senere ønsker støtte til et nytt veivalg, kan du kontakte oss.',
    open: 'Åpne oppgaver', optional: 'Valgfri informasjon',
    before: 'Før', during: 'Under', after: 'Etter', current: 'Nå', newVia: 'Ny VÍA er aktiv',
    newViaBody: 'Du har et nytt veivalg. Du finner den tidligere reisen og nye oppgaver her.',
    history: 'Tidligere faser', back: 'Tilbake til', contact: 'Kontakt din ansvarlige', guide: 'Slik fungerer reisen',
    documents: 'Mine dokumenter', day: 'Operativ dag', checkin: 'Kort innsjekk', sos: 'SOS',
    privacy: 'Personvern og rettigheter', account: 'Profil og konto', security: 'Sikkerhet',
    roadmap: 'VÍA-veikart', 'vida-plan': 'VIDA-plan', continue: 'Åpne neste steg',
    securityAction: 'Gå til sikkerhet', roadTask: 'Fortsett VÍA-veikartet', vidaTask: 'Se gjennom VIDA-planen',
    checkTask: 'Åpne dagens innsjekk', infoTask: 'Les praktisk informasjon',
    unavailable: 'Denne visningen gjelder deltakere', unavailableBody: 'Medarbeidere og brukere med flere roller beholder sin ordinære portal.',
    'via-open': 'VÍA · Åpen oppgave', 'via-submitted': 'VÍA · Innsendt', ser: 'SER · Innsjekk og operativ dag',
    vida: 'VIDA · Oppfølging', 'new-via': 'Ny VÍA · Aktiv', 'closed-contact': 'Avsluttet · Kontakt tilgjengelig',
    'closed-no-contact': 'Avsluttet · Uten kontaktpunkt', loadingExample: 'VÍA · Venter på data',
    unknownExample: 'VÍA · Ukjent status', aal1: 'VÍA · Ekstra bekreftelse kreves', staff: 'Medarbeider', mixed: 'Flere roller',
    verified: 'Identiteten er bekreftet i dette eksempelet.', unverified: 'Bekreft med Authenticator før du åpner beskyttede steg.',
    assuranceUnknown: 'Status for sikker innlogging er ikke tilgjengelig.', authenticator: 'Bruk Authenticator',
    code: 'Kode fra Authenticator', codeHelp: 'Bruk testkoden i dette eksempelet. Feltet tar ikke imot ekte koder.',
    useCode: 'Bruk testkode', bankid: 'BankID er ikke tilgjengelig ennå.',
    helpText: 'Her finner du hjelp underveis og tilgang til konto, sikkerhet og rettigheter.',
    sosText: 'Ved akutt fare i EU, ring 112. I prototypen vises informasjonen uten å starte en samtale.',
    roadmapText: 'Her åpnes ditt eget VÍA-veikart via den ordinære skjemaflyten.',
    vidaText: 'Her åpnes din egen oppfølgingsplan via den ordinære skjemaflyten.',
    checkinText: 'Her åpnes din egen innsjekk når den er tilgjengelig i SER.',
    dayText: 'Her finner du dagens avtalte møtepunkt og praktiske informasjon i SER.',
    contactText: 'Her vises kontaktpunktet for fasen din. Eksempelet inneholder ingen kontaktopplysninger.',
    guideText: 'VÍA handler om veivalg og forberedelse. I SER gjør du egne erfaringer underveis. I VIDA tar du med det du har lært inn i hverdagen.',
    documentsText: 'Her finner du dokumenter du har tilgang til i portalen.',
    privacyText: 'Her finner du informasjon om hvordan opplysninger brukes og hvordan du kan be om innsyn eller retting.',
    accountText: 'Her finner du innstillinger for profilen din og sikker innlogging.',
  },
  en: {
    skip: 'Skip to content', demo: 'Prototype with test data. No submissions, contact or account changes.',
    example: 'Show example', overview: 'Overview', journey: 'My journey', tasks: 'Tasks', help: 'Help & SOS',
    hello: 'Your Camino', intro: 'Find your next step and what you need along the way.',
    now: 'Next step', action: 'What you can do now', submitted: 'All done for now!',
    submittedBody: 'You have submitted your VÍA roadmap. Your VÍA contact will follow up. You do not need to do anything else right now.',
    quiet: 'No tasks right now', quietBody: 'See My journey for practical information about your current phase.',
    unknown: 'Status is unavailable', unknownBody: 'Your next step will appear here when your tasks are available.',
    loading: 'Loading your tasks', loadingBody: 'Your next step will appear when your status is up to date.',
    closed: 'The road ahead is yours.', closedBody: 'You can look back at your journey and find your documents.',
    closedContactBody: 'If you later want support with a new direction, you can contact us.',
    open: 'Open tasks', optional: 'Optional information',
    before: 'Before', during: 'During', after: 'After', current: 'Now', newVia: 'New VÍA is active',
    newViaBody: 'You have a new direction to explore. Find your previous journey and new tasks here.',
    history: 'Previous phases', back: 'Back to', contact: 'Contact your phase lead', guide: 'How the journey works',
    documents: 'My documents', day: 'Daily plan', checkin: 'Short check-in', sos: 'SOS',
    privacy: 'Privacy and rights', account: 'Profile and account', security: 'Security',
    roadmap: 'VÍA roadmap', 'vida-plan': 'VIDA plan', continue: 'Open next step',
    securityAction: 'Go to Security', roadTask: 'Continue your VÍA roadmap', vidaTask: 'Review your VIDA plan',
    checkTask: 'Open today’s check-in', infoTask: 'Read practical information',
    unavailable: 'This view is for participants', unavailableBody: 'Staff and people with multiple roles keep their usual portal.',
    'via-open': 'VÍA · Open task', 'via-submitted': 'VÍA · Submitted', ser: 'SER · Check-in and daily plan',
    vida: 'VIDA · Follow-up', 'new-via': 'New VÍA · Active', 'closed-contact': 'Closed · Contact available',
    'closed-no-contact': 'Closed · Without a contact point', loadingExample: 'VÍA · Loading data',
    unknownExample: 'VÍA · Unknown status', aal1: 'VÍA · Extra verification required', staff: 'Staff', mixed: 'Multiple roles',
    verified: 'Identity is confirmed in this example.', unverified: 'Use Authenticator before opening protected steps.',
    assuranceUnknown: 'Your secure sign-in status is unavailable.', authenticator: 'Use Authenticator',
    code: 'Authenticator code', codeHelp: 'Use the example code. This field does not accept real codes.',
    useCode: 'Use example code', bankid: 'BankID is not available yet.',
    helpText: 'Find help for your journey and access your account, safety settings and rights.',
    sosText: 'In an emergency in the EU, call 112. This prototype displays information without placing a call.',
    roadmapText: 'This is where your own VÍA roadmap opens through the existing form flow.',
    vidaText: 'This is where your own follow-up plan opens through the existing form flow.',
    checkinText: 'This is where your own check-in opens when available during SER.',
    dayText: 'Find today’s agreed meeting point and practical information during SER.',
    contactText: 'Find the contact for your phase here. The example contains no contact details.',
    guideText: 'VÍA is about direction and preparation. During SER you build your own experience. In VIDA you take what you learned back into everyday life.',
    documentsText: 'Find the documents you can access in the portal here.',
    privacyText: 'Find out how your information is used and how to ask for access or corrections.',
    accountText: 'Find your profile and secure sign-in options here.',
  },
};

const action = (title, destination, overrides = {}) => ({
  id: destination, title, destination, own: true, visible: true, requiredFromParticipant: true,
  status: 'OPEN', destinationGate: 'allowed', ...overrides,
});
const via = action('roadTask', 'roadmap');
const info = action('infoTask', 'guide', { requiredFromParticipant: false });
const base = {
  audience: 'participant-only', selfScope: true, stage: 'via', dataStatus: 'ready',
  actions: [via], assurance: 'aal2', contactAvailable: true,
};
const examples = {
  'via-open': { ...base, actions: [via, info] },
  'via-submitted': { ...base, actions: [info], roadmap: 'SUBMITTED' },
  ser: { ...base, stage: 'ser', actions: [action('checkTask', 'checkin')], canCheckIn: true, canOpenDay: true },
  vida: { ...base, stage: 'vida', actions: [action('vidaTask', 'vida-plan')] },
  'new-via': { ...base, stage: 'new-via', newViaAuthorized: true, history: ['via', 'ser', 'vida'] },
  'closed-contact': { ...base, stage: 'closed', actions: [], history: ['via', 'ser', 'vida'] },
  'closed-no-contact': { ...base, stage: 'closed', actions: [], contactAvailable: false },
  loadingExample: { ...base, dataStatus: 'loading' },
  unknownExample: { ...base, dataStatus: 'unknown' },
  aal1: { ...base, assurance: 'aal1', actions: [{ ...via, destinationGate: 'needs-verification' }] },
  staff: { audience: 'staff', selfScope: true },
  mixed: { ...base, audience: 'mixed' },
};

const detail = {
  contact: 'contactText', guide: 'guideText', documents: 'documentsText',
  day: 'dayText', checkin: 'checkinText', sos: 'sosText', privacy: 'privacyText',
  account: 'accountText', roadmap: 'roadmapText', 'vida-plan': 'vidaText',
};

const main = document.querySelector('#main');
const navigation = document.querySelector('#navigation');
const scenario = document.querySelector('#scenario');
const language = document.querySelector('#language');
let locale = 'nb';
let example = 'via-open';
let activeView;
let returnTo;
let returnFrom;
let simulatedVerification = false;

const t = key => copy[locale][key] ?? '';
const link = (view, label = t(view), type = 'text-link') => `<a class="${type}" href="#${view}">${label}</a>`;

function labelCount(model) {
  return model.openCount === null ? '' : `<p class="eyebrow">${t('open')} · ${model.openCount}</p>`;
}

function phaseCard(model, hasDetails) {
  const captions = { via: 'before', ser: 'during', vida: 'after' };
  const phases = model.phases.map(phase => {
    const current = model.stage === phase;
    return `<li${current ? ' aria-current="step"' : ''}><strong>${phase === 'via' ? 'VÍA' : phase.toUpperCase()}</strong><span>${t(captions[phase])}${current ? ` · ${t('current')}` : ''}</span></li>`;
  }).join('');
  const history = hasDetails && model.history.length ?
    `<p><strong>${t('history')}</strong> · ${model.history.map(phase => phase === 'via' ? 'VÍA' : phase.toUpperCase()).join(' · ')}</p>` : '';
  const views = model.availableViews;
  return `<section class="card">${hasDetails ? '' : `<h2>${t('journey')}</h2>`}<ol class="steps" aria-label="${t('journey')}">${phases}</ol>
    ${model.newVia ? `<h3>${t('newVia')}</h3><p>${t('newViaBody')}</p>` : ''}${history}
    <div class="context">${hasDetails
      ? ['contact', 'guide', 'documents', 'day', 'checkin'].filter(view => views.includes(view)).map(view => link(view)).join('')
      : link('journey') + (model.contactAvailable ? link('contact') : '') + link('documents') + (views.includes('day') ? link('day') : '')}</div></section>`;
}

function nextCard(model) {
  const titles = {
    action: 'action', submitted: 'submitted', quiet: 'quiet', loading: 'loading',
    unknown: 'unknown', closed: 'closed', 'closed-contact': 'closed',
  };
  const bodies = {
    submitted: 'submittedBody', quiet: 'quietBody', loading: 'loadingBody',
    unknown: 'unknownBody', closed: 'closedBody', 'closed-contact': 'closedContactBody',
  };
  const next = model.next;
  const actionMarkup = next ? `<p>${t(next.title)}</p>${link(next.target,
    t(next.target === 'security' ? 'securityAction' : 'continue'), 'primary')}` : '';
  return `<section class="hero"><div class="hero-copy"><p class="eyebrow">${t('now')}</p><h2>${t(titles[model.state])}</h2>
    ${next ? actionMarkup : `<p>${t(bodies[model.state])}</p>`}
    ${model.state === 'closed-contact' ? link('contact', t('contact'), 'primary') : ''}</div><div class="hero-photo" aria-hidden="true"></div></section>`;
}

function taskCard(model, expand) {
  const list = actions => `<ul class="actions">${actions.map(entry => {
    const target = entry.target;
    return `<li class="action">${target === 'tasks' ? t(entry.title) : link(target, t(entry.title))}</li>`;
  }).join('')}</ul>`;
  return `<section class="card">${expand ? '' : `<h2>${t('tasks')}</h2>`}${labelCount(model)}
    ${model.openCount === null ? `<p>${t(model.state === 'loading' ? 'loading' : 'unknown')}</p>` : ''}
    ${model.required.length ? list(expand ? model.required : model.required.slice(0, 2)) : ''}
    ${expand && model.optional.length ? `<h3>${t('optional')}</h3>${list(model.optional)}` : ''}
    ${expand ? '' : link('tasks')}</section>`;
}

function securityCard(model) {
  const verified = model.assurance === 'aal2';
  const start = model.assurance === 'aal1' ? `<button class="primary" id="authenticator" type="button" aria-controls="code-panel" aria-expanded="false">${t('authenticator')}</button>
    <div id="code-panel" class="code-panel" hidden>
      <p id="code-help">${t('codeHelp')}</p>
      <label for="demo-code">${t('code')}</label><br>
      <input id="demo-code" type="text" inputmode="numeric" maxlength="6" readonly value="123456" aria-describedby="code-help"><br>
      <button class="primary" type="button" id="simulate">${t('useCode')}</button>
    </div>` : '';
  const resume = verified && returnTo && returnTo !== 'security' && model.availableViews.includes(returnTo) ?
    link(returnTo, `${t('back')} ${t(returnTo)}`, 'primary') : '';
  return `<section class="card"><p>${t(verified ? 'verified' : model.assurance === 'aal1' ? 'unverified' : 'assuranceUnknown')}</p>
    ${start}${resume}<p class="eyebrow">${t('bankid')}</p></section>`;
}

function render(focusHeading = false) {
  const snapshot = examples[example];
  const model = participantJourney(simulatedVerification ? {
    ...snapshot, assurance: 'aal2',
    actions: snapshot.actions.map(entry => ({ ...entry, destinationGate: 'allowed' })),
  } : snapshot);
  const requested = location.hash.slice(1);
  const route = journeyRoute(model, requested);
  if (route.view === 'security' && activeView !== 'security') {
    returnFrom = activeView && model?.availableViews.includes(activeView) ? activeView : 'help';
    returnTo = example === 'aal1' && ['overview', 'tasks'].includes(returnFrom) ? 'roadmap' : returnFrom;
  }
  activeView = route.view;
  document.documentElement.lang = locale;
  document.title = `${t(model ? route.view : 'unavailable')} – AidMe VIDA`;
  document.querySelector('#skip').textContent = t('skip');
  document.querySelector('#demo-note').textContent = t('demo');
  document.querySelector('#scenario-label').textContent = t('example');
  document.querySelector('#sos').hidden = !model;
  language.textContent = locale === 'nb' ? 'English' : 'Norsk';
  language.lang = locale === 'nb' ? 'en' : 'nb';
  scenario.innerHTML = Object.keys(examples).map(id => `<option value="${id}">${t(id)}</option>`).join('');
  scenario.value = example;

  navigation.innerHTML = model ? `<nav aria-label="${locale === 'nb' ? 'Hovedmeny' : 'Main menu'}">${model.navigation.map(view =>
    `<a href="#${view}"${route.section === view ? ` aria-current="${route.view === view ? 'page' : 'location'}"` : ''}>${t(view)}</a>`).join('')}</nav>` : '';

  const heading = title => `<h1 id="view-title" tabindex="-1">${title}</h1>`;
  if (!model) main.innerHTML = heading(t('unavailable')) + `<p>${t('unavailableBody')}</p>`;
  else if (route.view === 'overview') {
    main.innerHTML = `<div>${heading(t('hello'))}<p class="subtitle">${t('intro')}</p></div>
      ${nextCard(model)}<div class="columns">${phaseCard(model, false)}${taskCard(model, false)}</div>`;
  } else if (route.view === 'journey') main.innerHTML = heading(t('journey')) + phaseCard(model, true);
  else if (route.view === 'tasks') main.innerHTML = heading(t('tasks')) + taskCard(model, true);
  else if (route.view === 'help') {
    main.innerHTML = heading(t('help')) + `<section class="card"><p>${t('helpText')}</p>
      ${['sos', 'privacy', 'account', 'security'].map(view => link(view)).join('')}</section>`;
  } else {
    const section = route.view === 'security' && model.availableViews.includes(returnFrom) ? returnFrom : route.section;
    const hasReturn = route.view === 'security' && model.assurance === 'aal2' && model.availableViews.includes(returnTo);
    const back = !hasReturn && section !== route.view ? link(section, `${t('back')} ${t(section)}`, 'back') : '';
    const body = route.view === 'security' ? securityCard(model) :
      `<section class="card"><p>${t(detail[route.view])}</p>${route.view === 'account' ? link('security') : ''}</section>`;
    main.innerHTML = back + heading(t(route.view)) + body;
  }

  document.querySelector('#authenticator')?.addEventListener('click', event => {
    const trigger = event.currentTarget;
    document.querySelector('#code-panel').hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    document.querySelector('#demo-code').focus();
  });
  document.querySelector('#simulate')?.addEventListener('click', () => {
    simulatedVerification = true;
    render(true);
  });
  if (focusHeading) document.querySelector('#view-title').focus();
}

window.addEventListener('hashchange', () => render(location.hash !== '#main'));
scenario.addEventListener('change', event => {
  example = event.currentTarget.value;
  simulatedVerification = false;
  activeView = undefined;
  returnTo = undefined;
  returnFrom = undefined;
  history.replaceState(null, '', '#overview');
  render(true);
});
language.addEventListener('click', () => {
  locale = locale === 'nb' ? 'en' : 'nb';
  render();
});
document.querySelector('#skip').addEventListener('click', event => {
  event.preventDefault();
  main.focus();
});
render();
