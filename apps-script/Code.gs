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
    MailApp.sendEmail({
      to: email,
      subject: 'Eventy - Potvrdenie e-mailovej adresy',
      body: 'Váš overovací kód pre Eventy je: ' + code + '\nPlatnosť kódu je 10 minút.',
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