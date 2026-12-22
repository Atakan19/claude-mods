const TABLE = {
  de: {
    allow: 'Erlauben', deny: 'Ablehnen', always: 'Immer erlauben', app: 'Claude-App', later: 'Später', back: 'Zurück', done: 'Fertig', more: n => `${n} weitere`, next: 'Mehr',
    sent: 'Gesendet', lost: 'Kam nicht an', wants: (chat, tool) => `${chat}: Claude möchte ${tool} ausführen`, asks: chat => `${chat} fragt`, inApp: chat => `${chat} wartet auf dich. Diese Anfrage geht nur in der Claude-App.`, seen: 'Die Claude-App fragt etwas. Lies es dort und antworte hier.',
    working: 'arbeitet', waiting: 'wartet', finished: 'fertig', failed: 'Fehler', idle: 'bereit', stop: 'Stopp', dictate: 'Diktat', send: 'Senden', up: 'Chat davor', down: 'Chat danach', leave: 'Profil zurück', none: 'Kein Chat offen',
    context: 'Kontext', fiveHour: '5 Std.', sevenDay: '7 Tage', several: 'mehrere möglich',
  },
  en: {
    allow: 'Allow', deny: 'Deny', always: 'Always allow', app: 'Claude app', later: 'Later', back: 'Back', done: 'Done', more: n => `${n} more`, next: 'More',
    sent: 'Sent', lost: 'Not received', wants: (chat, tool) => `${chat}: Claude wants to run ${tool}`, asks: chat => `${chat} asks`, inApp: chat => `${chat} waits for you. This one is answered in the Claude app only.`, seen: 'The Claude app asks something. Read it there, answer here.',
    working: 'working', waiting: 'waiting', finished: 'done', failed: 'failed', idle: 'ready', stop: 'Stop', dictate: 'Dictate', send: 'Send', up: 'Chat above', down: 'Chat below', leave: 'Last profile', none: 'No chat open',
    context: 'Context', fiveHour: '5 h', sevenDay: '7 days', several: 'several possible',
  },
}
export const words = lang => TABLE[lang] ?? TABLE.en
