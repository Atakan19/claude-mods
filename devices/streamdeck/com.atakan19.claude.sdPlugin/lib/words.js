const TABLE = {
  de: {
    allow: 'Erlauben', deny: 'Ablehnen', always: 'Immer erlauben', app: 'Claude-App', later: 'Später', back: 'Zurück', done: 'Fertig', more: n => `${n} weitere`, next: 'Mehr',
    sent: 'Gesendet', lost: 'Kam nicht an', wants: tool => `Claude möchte ${tool} ausführen`, inApp: 'Claude wartet auf dich. Diese Anfrage geht nur in der Claude-App.', asleep: 'schläft', asleepAsk: 'Der Chat schläft inzwischen. Öffne ihn und antworte dort.', open: 'Öffnen', cloudOff: 'Cloud ist aus', start: 'starten',
    working: 'arbeitet', waiting: 'wartet', finished: 'fertig', failed: 'Fehler', idle: 'bereit', stop: 'Stopp', dictate: 'Diktat', send: 'Senden', up: 'Chat davor', down: 'Chat danach', leave: 'Profil zurück', none: 'Kein Chat offen',
    context: 'Kontext', fiveHour: '5 Std.', sevenDay: '7 Tage', several: 'mehrere möglich', limits: 'Limits', unknown: 'unbekannt', handoff: 'Handoff', sure: 'Handoff: sicher?', reply: 'Antwort?', asks: n => (n === 1 ? '1 wartet' : `${n} warten`),
  },
  en: {
    allow: 'Allow', deny: 'Deny', always: 'Always allow', app: 'Claude app', later: 'Later', back: 'Back', done: 'Done', more: n => `${n} more`, next: 'More',
    sent: 'Sent', lost: 'Not received', wants: tool => `Claude wants to run ${tool}`, inApp: 'Claude waits for you. This one is answered in the Claude app only.', asleep: 'asleep', asleepAsk: 'This chat fell asleep. Open it and answer there.', open: 'Open', cloudOff: 'Cloud is off', start: 'start',
    working: 'working', waiting: 'waiting', finished: 'done', failed: 'failed', idle: 'ready', stop: 'Stop', dictate: 'Dictate', send: 'Send', up: 'Chat above', down: 'Chat below', leave: 'Last profile', none: 'No chat open',
    context: 'Context', fiveHour: '5 h', sevenDay: '7 days', several: 'several possible', limits: 'Limits', unknown: 'unknown', handoff: 'Handoff', sure: 'Handoff: sure?', reply: 'Reply?', asks: n => (n === 1 ? '1 waits' : `${n} wait`),
  },
}
export const words = lang => TABLE[lang] ?? TABLE.en
