function doPost(e) {
  try {
    const request = JSON.parse(e.postData.contents || '{}');
    const expectedSecret = PropertiesService.getScriptProperties().getProperty('EVENTY_SHARED_SECRET');
    if (!expectedSecret || request.secret !== expectedSecret) {
      return jsonResponse({ success: false, error: 'Unauthorized.' });
    }

    if (request.action === 'sendVerification') {
      return jsonResponse(sendVerification(request.email));
    }
    if (request.action === 'verifyCode') {
      return jsonResponse(verifyCode(request.email, request.code));
    }
    if (request.action === 'scheduleReminder') {
      return jsonResponse(scheduleReminder(request.email, request.date, request.title));
    }
    return jsonResponse({ success: false, error: 'Unknown action.' });
  } catch (error) {
    return jsonResponse({ success: false, error: error.message || 'Request failed.' });
  }
}

function sendVerification(email) {
  email = normalizeEmail(email);
  const code = String(Math.floor(100000 + Math.random() * 900000));
  const properties = PropertiesService.getScriptProperties();
  const key = codeCacheKey(email);
  properties.setProperty(key, JSON.stringify({
    code: code,
    expiresAt: Date.now() + 10 * 60 * 1000,
    attempts: 0
  }));
  try {
    const subject = 'Eventy - Overenie e-mailovej adresy';
    const body = [
      'Overte svoju e-mailovú adresu v Eventy.',
      '',
      'Váš 6-miestny overovací kód je: ' + code,
      'Kód platí 10 minút.',
      '',
      'Ak ste si účet nevyžiadali, tento e-mail ignorujte.'
    ].join('\n');
    const htmlBody = [
      '<!doctype html><html><body style="margin:0;padding:0;background:#f2f4f7;font-family:Arial,Helvetica,sans-serif;color:#202124">',
      '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f2f4f7;padding:32px 12px"><tr><td align="center">',
      '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#ffffff;border:1px solid #e3e5e8;border-radius:12px;overflow:hidden">',
      '<tr><td style="background:#2a0006;padding:22px 28px;color:#ffffff;font-size:20px;font-weight:bold;letter-spacing:2px">EVENTY</td></tr>',
      '<tr><td style="padding:30px 28px 12px"><h1 style="margin:0 0 12px;font-size:23px;line-height:1.3;color:#202124">Overenie e-mailovej adresy</h1>',
      '<p style="margin:0;font-size:15px;line-height:1.6;color:#4b5563">Použite tento kód na dokončenie vytvorenia účtu:</p></td></tr>',
      '<tr><td align="center" style="padding:20px 28px"><div style="display:inline-block;padding:16px 22px;background:#fff3f4;border:1px solid #ffd3d8;border-radius:8px;color:#c90019;font-size:32px;font-weight:bold;letter-spacing:8px;font-family:monospace">' + code + '</div>',
      '<p style="margin:12px 0 0;font-size:13px;color:#6b7280">Kód platí 10 minút. Skopírujte ho a vložte do formulára v Eventy.</p></td></tr>',
      '<tr><td style="padding:8px 28px 28px"><a href="https://gamerstudios66.github.io/eventy/" style="display:inline-block;padding:12px 18px;background:#d6001c;border-radius:7px;color:#ffffff;text-decoration:none;font-size:14px;font-weight:bold">Otvoriť Eventy</a>',
      '<p style="margin:22px 0 0;font-size:12px;line-height:1.5;color:#6b7280">Ak ste si účet nevyžiadali, tento e-mail môžete ignorovať.</p></td></tr>',
      '</table><p style="margin:16px 0 0;font-size:11px;color:#7a7f87">Automatická správa služby Eventy</p>',
      '</td></tr></table></body></html>'
    ].join('');
    MailApp.sendEmail({
      to: email,
      subject: subject,
      body: body,
      htmlBody: htmlBody,
      name: 'Eventy'
    });
  } catch (error) {
    properties.deleteProperty(key);
    throw error;
  }
  return { success: true };
}

function verifyCode(email, code) {
  email = normalizeEmail(email);
  code = String(code || '').trim();
  const properties = PropertiesService.getScriptProperties();
  const key = codeCacheKey(email);
  const storedValue = properties.getProperty(key);
  if (!storedValue) {
    return { success: false, error: 'Nesprávny alebo expirovaný kód.' };
  }

  let verification;
  try {
    verification = JSON.parse(storedValue);
  } catch (error) {
    properties.deleteProperty(key);
    return { success: false, error: 'Nesprávny alebo expirovaný kód.' };
  }
  if (Date.now() > verification.expiresAt || verification.attempts >= 5) {
    properties.deleteProperty(key);
    return { success: false, error: 'Nesprávny alebo expirovaný kód.' };
  }
  if (verification.code !== code) {
    verification.attempts++;
    properties.setProperty(key, JSON.stringify(verification));
    return { success: false, error: 'Nesprávny alebo expirovaný kód.' };
  }
  properties.deleteProperty(key);
  return { success: true, verified: true };
}

function scheduleReminder(email, date, title) {
  email = normalizeEmail(email);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) || !String(title || '').trim()) {
    throw new Error('Invalid reminder details.');
  }
  const sheet = getReminderSheet();
  sheet.appendRow([email, date, String(title).trim().slice(0, 200), 'PENDING']);
  ensureReminderTrigger();
  return { success: true };
}

function sendDueReminders() {
  const sheet = getReminderSheet();
  const rows = sheet.getDataRange().getValues();
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  for (let index = 1; index < rows.length; index++) {
    const [email, date, title, status] = rows[index];
    if (status !== 'PENDING' || !email || !date) continue;
    const eventDate = date instanceof Date
      ? Utilities.formatDate(date, Session.getScriptTimeZone(), 'yyyy-MM-dd')
      : String(date);
    if (eventDate < today) {
      sheet.getRange(index + 1, 4).setValue('EXPIRED');
      continue;
    }
    if (eventDate === today) {
      MailApp.sendEmail({
        to: email,
        subject: 'Eventy - Pripomienka udalosti',
        body: 'Pripomíname vám dnešnú udalosť: ' + title + '\nDátum: ' + eventDate,
        name: 'Eventy'
      });
      sheet.getRange(index + 1, 4).setValue('SENT');
    }
  }
}

function getReminderSheet() {
  const properties = PropertiesService.getScriptProperties();
  let spreadsheetId = properties.getProperty('EVENTY_REMINDER_SHEET_ID');
  let spreadsheet;
  if (spreadsheetId) {
    spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  } else {
    spreadsheet = SpreadsheetApp.create('Eventy Event Reminders');
    properties.setProperty('EVENTY_REMINDER_SHEET_ID', spreadsheet.getId());
  }
  const sheet = spreadsheet.getSheets()[0];
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['Email', 'Event date', 'Event title', 'Status']);
  }
  return sheet;
}

function ensureReminderTrigger() {
  const exists = ScriptApp.getProjectTriggers().some(function(trigger) {
    return trigger.getHandlerFunction() === 'sendDueReminders';
  });
  if (!exists) {
    ScriptApp.newTrigger('sendDueReminders').timeBased().everyDays(1).atHour(9).create();
  }
}

function normalizeEmail(email) {
  email = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Invalid email address.');
  }
  return email;
}

function codeCacheKey(email) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, email);
  return 'verification:' + digest.map(function(byte) {
    return ('0' + (byte & 255).toString(16)).slice(-2);
  }).join('');
}

function jsonResponse(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}