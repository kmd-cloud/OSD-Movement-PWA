/**
 * ============================================================================
 * OSD MOVEMENT (Odisha Swabhiman Defender) - Official Google Apps Script Backend
 * ============================================================================
 * Architecture : Google Apps Script Web App API + Private Google Sheet Database
 * Version      : 2.4 (Security Hardening + Circulars + Forgot/Admin Password Reset)
 *
 * SETUP INSTRUCTIONS FOR NEW INSTALLATIONS:
 * 1. Create a brand-new Google Sheet (keep it PRIVATE - "Restricted / Only You").
 * 2. Open menu: Extensions -> Apps Script.
 * 3. Delete any default code in Code.gs and paste this ENTIRE file.
 * 4. Click Save (floppy disk icon).
 * 5. Run these 3 functions ONCE from the toolbar dropdown (approve permissions):
 *    - Step A: setupSheets             (creates/updates all tabs + headers + counters)
 *    - Step B: createInitialAdmin      (creates your first super_admin login)
 *    - Step C: setupDailyBackupTrigger (schedules automatic daily Drive backups)
 * 6. Deploy as a Web App:
 *    - Click Deploy -> New deployment -> Select type: Web app
 *    - Execute as: Me (your Google account)
 *    - Who has access: Anyone
 *    - Click Deploy and copy the Web App URL (ends with /exec).
 * 7. Paste that Web App URL into your OSD Connect frontend config.js file.
 *
 * UPGRADE / RE-DEPLOYMENT INSTRUCTIONS FOR EXISTING INSTALLATIONS (v2.4):
 * 1. Replace your Apps Script Code.gs contents with this updated file and click Save.
 * 2. Select `setupSheets` from the top toolbar dropdown and click Run ONCE.
 *    -> This safely appends any missing tabs/columns without touching existing rows:
 *       - Circulars tab: `circularId`, `title`, `message`, `priority`, `createdAt`, `createdBy`
 *       - Settings tab : Seeds `latestApkVersionCode` and `apkDownloadUrl` (optional APK check)
 * 3. Re-deploy so live users get the updated backend:
 *    -> Click Deploy -> Manage deployments -> Click Edit (pencil icon)
 *    -> Set Version to "New version" -> Click Deploy.
 * ============================================================================
 */

// ----------------------------------------------------------------------------
// CONFIGURATION (Customize your initial admin password before running Step B)
// ----------------------------------------------------------------------------
var INITIAL_ADMIN_USERNAME = 'admin';
var INITIAL_ADMIN_PASSWORD = 'osd@2026'; // Change this before running createInitialAdmin()!
var BACKUP_FOLDER_NAME       = 'OSD_Movement_Backups';
var MAX_BACKUPS_TO_KEEP      = 30;
var SESSION_DURATION_DAYS    = 7;
var FALLBACK_SECRET_SALT     = 'OSD_SWABHIMAN_2026_DEFENDER_SALT';
var MAX_LOGIN_ATTEMPTS       = 5;
var RATE_LIMIT_WINDOW_SEC    = 900; // 15 minutes

// All Sheet Tab Names
var TABS = {
  PEOPLE:      'People',
  ACCOUNTS:    'Accounts',
  SESSIONS:    'Sessions',
  WORK_LOGS:   'WorkLogs',
  COUNTERS:    'Counters',
  ADMIN_USERS: 'AdminUsers',
  NEWS:        'News',
  SETTINGS:    'Settings',
  AUDIT_LOG:   'AuditLog',
  INVITES:     'Invites',
  CIRCULARS:   'Circulars'
};

// Open Self-Apply Roles (5 Streamlined Public Roles)
var OPEN_SELF_APPLY_ROLES = [
  'OSD-PM',    // Primary Member
  'OSD-COORD', // Field Coordinator
  'OSD-LDR',   // Leadership / Committee
  'OSD-SUP',   // Supporter
  'OSD-PE'     // Professional Expert
];

// Invitation / Admin-Assigned Roles
var INVITATION_ONLY_ROLES = [
  'OSD-FC',    // Founding Circle (Invitation / Admin-Assigned)
  'OSD-AC'     // Advisory Council (Super Admin appointment only)
];

// Legacy Roles preserved for 100% backward compatibility with existing Sheet rows
var LEGACY_ROLES = [
  'OSD-VOL',   // Legacy Volunteer (merged into OSD-COORD)
  'OSD-AM'     // Legacy Active Member
];

var VALID_PUBLIC_ROLES = OPEN_SELF_APPLY_ROLES;

var ALL_ROLES = OPEN_SELF_APPLY_ROLES
  .concat(INVITATION_ONLY_ROLES)
  .concat(LEGACY_ROLES);

// Default Role-Based Monthly Targets (Members Added, Social Work, Meetings Conducted)
var DEFAULT_ROLE_TARGETS = {
  'OSD-PM':    { membersAdded: 2,  socialWork: 1, meetings: 1 },
  'OSD-COORD': { membersAdded: 15, socialWork: 4, meetings: 4 },
  'OSD-LDR':   { membersAdded: 40, socialWork: 6, meetings: 6 },
  'OSD-SUP':   { membersAdded: 5,  socialWork: 2, meetings: 1 },
  'OSD-PE':    { membersAdded: 3,  socialWork: 2, meetings: 2 },
  'OSD-VOL':   { membersAdded: 15, socialWork: 4, meetings: 4 },
  'OSD-AM':    { membersAdded: 5,  socialWork: 2, meetings: 2 },
  'OSD-FC':    { membersAdded: 25, socialWork: 4, meetings: 4 },
  'OSD-AC':    { membersAdded: 5,  socialWork: 2, meetings: 2 }
};

var VALID_WORK_CATEGORIES = ['membersAdded', 'socialWork', 'meetings'];

// Valid Application Status Values
var VALID_STATUSES = [
  'Pending',
  'Under Verification',
  'More Info Required',
  'Approved',
  'Rejected',
  'Inactive'
];

// ============================================================================
// 1. INITIAL SETUP & SEED FUNCTIONS (Run from Apps Script Editor)
// ============================================================================

/**
 * STEP A: Creates all 9 required tabs with headers, plain-text phone formatting,
 * initial role counters, and default movement settings.
 */
function setupSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  initTab_(ss, TABS.PEOPLE, [
    'code', 'type', 'status', 'name', 'phone', 'email',
    'district', 'constituency', 'block', 'panchayat', 'village',
    'detailsJSON', 'adminNotes', 'joinDate', 'updatedAt',
    'politicalPartyMember', 'politicalPartyName'
  ]);

  initTab_(ss, TABS.ACCOUNTS, [
    'phone', 'passwordHash', 'code', 'createdAt'
  ]);

  initTab_(ss, TABS.SESSIONS, [
    'token', 'userId', 'role', 'assignedDistrict', 'expiresAt', 'createdAt'
  ]);

  initTab_(ss, TABS.WORK_LOGS, [
    'id', 'code', 'name', 'date', 'hours', 'activity',
    'district', 'constituency', 'notes', 'loggedAt',
    'category', 'count'
  ]);

  initTab_(ss, TABS.COUNTERS, [
    'type', 'count'
  ]);

  initTab_(ss, TABS.ADMIN_USERS, [
    'username', 'passwordHash', 'role', 'assignedDistrict'
  ]);

  initTab_(ss, TABS.NEWS, [
    'id', 'dateEn', 'titleEn', 'bodyEn', 'titleOr', 'bodyOr',
    'category', 'published', 'createdBy', 'createdAt'
  ]);

  initTab_(ss, TABS.SETTINGS, [
    'key', 'value', 'updatedAt'
  ]);

  initTab_(ss, TABS.AUDIT_LOG, [
    'timestamp', 'actorUsername', 'actorRole', 'action', 'targetCode', 'details'
  ]);

  initTab_(ss, TABS.INVITES, [
    'inviteCode', 'roleCode', 'inviteeName', 'inviteePhone',
    'status', 'createdAt', 'usedByCode', 'usedAt'
  ]);

  initTab_(ss, TABS.CIRCULARS, [
    'circularId', 'title', 'message', 'priority', 'createdAt', 'createdBy'
  ]);

  // Format phone columns as Plain Text so Sheets never strips leading zeros
  ss.getSheetByName(TABS.PEOPLE).getRange('E:E').setNumberFormat('@');
  ss.getSheetByName(TABS.ACCOUNTS).getRange('A:A').setNumberFormat('@');
  ss.getSheetByName(TABS.INVITES).getRange('D:D').setNumberFormat('@');

  // Seed initial sequential counters for all OSD categories with floor = 1
  // (Reserves #00001 across every role prefix; public/invited registrations start at -00002)
  var countersSheet = ss.getSheetByName(TABS.COUNTERS);
  var cRows = countersSheet.getDataRange().getValues();
  var existingCounters = {};
  for (var ci = 1; ci < cRows.length; ci++) {
    var rKey = String(cRows[ci][0] || '').trim();
    if (!rKey) continue;
    existingCounters[rKey] = true;
    var rVal = parseInt(cRows[ci][1], 10) || 0;
    if (rVal < 1) {
      countersSheet.getRange(ci + 1, 2).setValue(1);
    }
  }
  ALL_ROLES.forEach(function (roleCode) {
    if (!existingCounters[roleCode]) {
      countersSheet.appendRow([roleCode, 1]);
    }
  });

  // Seed default Settings if empty
  var settingsSheet = ss.getSheetByName(TABS.SETTINGS);
  var existingSettings = getColumnValuesSet_(settingsSheet, 0);
  var now = new Date().toISOString();
  var defaultSettings = [
    ['movementName', 'OSD Movement (Odisha Swabhiman Defender)', now],
    ['tagline', 'Ama Swabhiman, Ama Adhikar', now],
    ['backupFolderName', BACKUP_FOLDER_NAME, now],
    ['registrationMode', 'ADMIN_APPROVAL_NO_OTP', now],
    ['roleTargetsJSON', JSON.stringify(DEFAULT_ROLE_TARGETS), now],
    ['latestApkVersionCode', '1', now],
    ['apkDownloadUrl', '', now]
  ];
  defaultSettings.forEach(function (row) {
    if (!existingSettings[row[0]]) {
      settingsSheet.appendRow(row);
    }
  });

  Logger.log('OSD Movement: All 9 sheet tabs are ready!');
}

/**
 * STEP B: Creates the first super_admin account so you can log in immediately.
 * Edit INITIAL_ADMIN_USERNAME / INITIAL_ADMIN_PASSWORD at the top before running.
 */
function createInitialAdmin() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var adminSheet = ss.getSheetByName(TABS.ADMIN_USERS);
  if (!adminSheet) {
    setupSheets();
    adminSheet = ss.getSheetByName(TABS.ADMIN_USERS);
  }

  var data = adminSheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim().toLowerCase() === INITIAL_ADMIN_USERNAME.toLowerCase()) {
      Logger.log('Admin "' + INITIAL_ADMIN_USERNAME + '" already exists. No duplicate created.');
      return;
    }
  }

  var saltedHash = hashPasswordSalted_(INITIAL_ADMIN_PASSWORD);
  adminSheet.appendRow([
    INITIAL_ADMIN_USERNAME,
    saltedHash,
    'super_admin',
    '' // Empty assignedDistrict means access to ALL 30 Odisha districts
  ]);

  appendAuditLog_(
    'SYSTEM',
    'super_admin',
    'createInitialAdmin',
    INITIAL_ADMIN_USERNAME,
    'Initial super_admin account created'
  );

  Logger.log('Initial super_admin created! Username: ' + INITIAL_ADMIN_USERNAME);
}

/**
 * STEP C: Schedules an automatic daily backup around 2:00 AM.
 */
function setupDailyBackupTrigger() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'backupSpreadsheetDaily') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }

  ScriptApp.newTrigger('backupSpreadsheetDaily')
    .timeBased()
    .everyDays(1)
    .atHour(2)
    .create();

  Logger.log('Daily backup trigger installed (runs every day around 2:00 AM into Drive folder "' + BACKUP_FOLDER_NAME + '").');
}

/**
 * Copies this entire Google Sheet into the Google Drive folder "OSD_Movement_Backups".
 * Automatically trims backups older than MAX_BACKUPS_TO_KEEP (default: 30 days).
 */
function backupSpreadsheetDaily() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var folder = getOrCreateBackupFolder_(BACKUP_FOLDER_NAME);
  var timestamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd_HHmm');
  var backupName = 'OSD_Movement_Backup_' + timestamp;

  var file = DriveApp.getFileById(ss.getId());
  var copy = file.makeCopy(backupName, folder);

  // Prune old backups beyond MAX_BACKUPS_TO_KEEP
  var files = [];
  var iter = folder.getFiles();
  while (iter.hasNext()) {
    var f = iter.next();
    files.push({ file: f, created: f.getDateCreated().getTime() });
  }
  files.sort(function (a, b) { return b.created - a.created; });
  for (var i = MAX_BACKUPS_TO_KEEP; i < files.length; i++) {
    files[i].file.setTrashed(true);
  }

  appendAuditLog_(
    'SYSTEM',
    'system',
    'backupSpreadsheetDaily',
    copy.getId(),
    'Created daily backup: ' + backupName
  );

  Logger.log('Backup created successfully: ' + backupName + ' (ID: ' + copy.getId() + ')');
}

// ============================================================================
// 2. HTTP ENTRY POINTS (doGet Health Check + doPost 17-Action Router)
// ============================================================================

function doGet() {
  return jsonResponse_({
    success: true,
    service: 'OSD Movement (Odisha Swabhiman Defender) API',
    version: '2.0',
    status: 'online',
    timestamp: new Date().toISOString()
  });
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({ success: false, error: 'Empty request body.' });
    }

    var payload = JSON.parse(e.postData.contents);
    var action  = payload.action || '';
    var token   = payload.token || '';
    var data    = payload.data || {};
    var result;

    switch (action) {
      // ---- Member & Public Actions (8) ----
      case 'register':
        result = handleRegister_(data);
        break;
      case 'login':
        result = handleLogin_(data);
        break;
      case 'logout':
        result = handleLogout_(token);
        break;
      case 'getMyProfile':
        result = handleGetMyProfile_(token);
        break;
      case 'updateMyProfile':
        result = handleUpdateMyProfile_(token, data);
        break;
      case 'logWork':
        result = handleLogWork_(token, data);
        break;
      case 'getMyWorkLogs':
        result = handleGetMyWorkLogs_(token);
        break;
      case 'getPublicNews':
        result = handleGetPublicNews_();
        break;
      case 'getRoleTargets':
        result = handleGetRoleTargets_();
        break;
      case 'validateInvite':
        result = handleValidateInvite_(data);
        break;
      case 'getCirculars':
        result = handleGetCirculars_();
        break;
      case 'resetMemberPassword':
        result = handleResetMemberPassword_(data);
        break;

      // ---- Admin Actions ----
      case 'adminLogin':
        result = handleAdminLogin_(data);
        break;
      case 'adminListApplications':
        result = handleAdminListApplications_(token, data);
        break;
      case 'adminGetApplication':
        result = handleAdminGetApplication_(token, data);
        break;
      case 'adminUpdateStatus':
        result = handleAdminUpdateStatus_(token, data);
        break;
      case 'adminChangeCategory':
        result = handleAdminChangeCategory_(token, data);
        break;
      case 'adminOrgSummary':
        result = handleAdminOrgSummary_(token);
        break;
      case 'adminExport':
        result = handleAdminExport_(token, data);
        break;
      case 'adminAddNews':
        result = handleAdminAddNews_(token, data);
        break;
      case 'adminListAuditLog':
        result = handleAdminListAuditLog_(token, data);
        break;
      case 'adminUpdateRoleTargets':
        result = handleAdminUpdateRoleTargets_(token, data);
        break;
      case 'adminCreateInvite':
        result = handleAdminCreateInvite_(token, data);
        break;
      case 'adminListInvites':
        result = handleAdminListInvites_(token, data);
        break;
      case 'adminRevokeInvite':
        result = handleAdminRevokeInvite_(token, data);
        break;
      case 'adminPublishCircular':
        result = handleAdminPublishCircular_(token, data);
        break;
      case 'adminDeleteCircular':
        result = handleAdminDeleteCircular_(token, data);
        break;
      case 'adminResetMemberPassword':
        result = handleAdminResetMemberPassword_(token, data);
        break;

      default:
        result = { success: false, error: 'Unknown action: ' + action };
    }

    return jsonResponse_(result);
  } catch (err) {
    return jsonResponse_({
      success: false,
      error: 'Server error: ' + (err && err.message ? err.message : String(err))
    });
  }
}

// ============================================================================
// 3. PUBLIC & MEMBER HANDLERS (8 Actions)
// ============================================================================

function handleRegister_(data) {
  var name         = sanitizeText_(data.name);
  var phone        = normalizePhone_(data.phone);
  var password     = String(data.password || '');
  var roleType     = sanitizeText_(data.type || data.role || 'OSD-PM').toUpperCase();
  var district     = sanitizeText_(data.district);
  var constituency = sanitizeText_(data.constituency);

  // Conditional Political Party Membership (for ECI Registration Eligibility tracking)
  var partyMemberRaw = sanitizeText_(data.politicalPartyMember);
  var politicalPartyMember = (partyMemberRaw === 'Yes' || partyMemberRaw === 'No') ? partyMemberRaw : 'No';
  var politicalPartyName = politicalPartyMember === 'Yes'
    ? sanitizeText_(data.politicalPartyName)
    : 'None';

  var inviteCode = sanitizeText_(data.inviteCode).toUpperCase();
  var isInviteOnlyRole = (INVITATION_ONLY_ROLES.indexOf(roleType) !== -1);

  if (!name) return { success: false, error: 'Full name is required.' };
  if (phone.length !== 10) return { success: false, error: 'A valid 10-digit mobile number is required.' };
  if (password.length < 6) return { success: false, error: 'Password must be at least 6 characters.' };
  if (!district || !constituency) return { success: false, error: 'District and Assembly Constituency are required.' };
  if (politicalPartyMember === 'Yes' && !politicalPartyName) {
    return { success: false, error: 'Please specify the political party name.' };
  }
  if (!isInviteOnlyRole && OPEN_SELF_APPLY_ROLES.indexOf(roleType) === -1) {
    return { success: false, error: 'Invalid role category.' };
  }
  if (isInviteOnlyRole && !inviteCode) {
    return { success: false, error: 'A valid invitation code is required for ' + roleType + '.' };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    var ss            = SpreadsheetApp.getActiveSpreadsheet();
    var accountsSheet = ss.getSheetByName(TABS.ACCOUNTS);
    var peopleSheet   = ss.getSheetByName(TABS.PEOPLE);
    var countersSheet = ss.getSheetByName(TABS.COUNTERS);

    // If invitation-only role, verify Active inviteCode matching exact roleCode
    var invitesSheet = null;
    var inviteRowNum = -1;
    if (isInviteOnlyRole) {
      invitesSheet = getOrInitInvitesSheet_(ss);
      var invRows = invitesSheet.getDataRange().getValues();
      for (var k = 1; k < invRows.length; k++) {
        var rowCode = String(invRows[k][0] || '').trim().toUpperCase();
        var rowRole = String(invRows[k][1] || '').trim().toUpperCase();
        var rowStatus = String(invRows[k][4] || '').trim();
        if (rowCode === inviteCode) {
          if (rowStatus !== 'Active') {
            return { success: false, error: 'This invitation code has already been used or revoked.' };
          }
          if (rowRole !== roleType) {
            return { success: false, error: 'This invitation code is issued for ' + rowRole + ', not ' + roleType + '.' };
          }
          inviteRowNum = k + 1;
          break;
        }
      }
      if (inviteRowNum === -1) {
        return { success: false, error: 'Invalid invitation code. Founding Circle (OSD-FC) and Advisory Council (OSD-AC) require a valid invitation.' };
      }
    }

    // Prevent duplicate phone registration
    var accData = accountsSheet.getDataRange().getValues();
    for (var i = 1; i < accData.length; i++) {
      if (normalizePhone_(accData[i][0]) === phone) {
        return { success: false, error: 'This mobile number is already registered. Please log in instead.' };
      }
    }

    // Check if this is the reserved Founding President code (FC-00001 -> OSD-FC-00001)
    var isPresidentReservedInvite = (isInviteOnlyRole && roleType === 'OSD-FC' && inviteCode === 'FC-00001');
    var presidentAlreadyExists = false;
    if (isPresidentReservedInvite) {
      var pRows = peopleSheet.getDataRange().getValues();
      for (var pIdx = 1; pIdx < pRows.length; pIdx++) {
        if (String(pRows[pIdx][0] || '').trim().toUpperCase() === 'OSD-FC-00001') {
          presidentAlreadyExists = true;
          break;
        }
      }
      if (presidentAlreadyExists) {
        return { success: false, error: 'Reserved Founding President ID (OSD-FC-00001) is already registered.' };
      }
    }

    var uniqueCode = isPresidentReservedInvite
      ? 'OSD-FC-00001'
      : nextMemberCode_(countersSheet, roleType);
    var initialStatus = isPresidentReservedInvite ? 'Approved' : 'Pending';
    var adminNote = isPresidentReservedInvite
      ? 'Founding President Reserved Profile (Pre-Approved OSD-FC-00001)'
      : 'Submitted via OSD Movement Portal (Awaiting Admin Verification)';
    var now = new Date().toISOString();

    var detailsObj = {
      occupation: sanitizeText_(data.occupation),
      skills: sanitizeText_(data.skills),
      dob: sanitizeText_(data.dob),
      voterLast4: sanitizeText_(data.voterLast4).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(-4),
      photo: data.photo ? String(data.photo) : '',
      reason: sanitizeText_(data.reason),
      politicalPartyMember: politicalPartyMember,
      politicalPartyName: politicalPartyName,
      standardDeclaration: Boolean(data.standardDeclaration !== false),
      leadershipDeclaration: Boolean(data.leadershipDeclaration),
      workingProfessionalDeclaration: Boolean(data.workingProfessionalDeclaration),
      transferConsent: Boolean(data.transferConsent)
    };

    var saltedHash = hashPasswordSalted_(password);

    peopleSheet.appendRow([
      uniqueCode,
      roleType,
      initialStatus,
      sanitizeSheetCell_(name),
      "'" + phone,
      sanitizeSheetCell_(sanitizeText_(data.email)),
      sanitizeSheetCell_(district),
      sanitizeSheetCell_(constituency),
      sanitizeSheetCell_(sanitizeText_(data.block)),
      sanitizeSheetCell_(sanitizeText_(data.panchayat)),
      sanitizeSheetCell_(sanitizeText_(data.village)),
      JSON.stringify(detailsObj),
      adminNote,
      now,
      now,
      politicalPartyMember,
      sanitizeSheetCell_(politicalPartyName)
    ]);

    accountsSheet.appendRow([
      "'" + phone,
      saltedHash,
      uniqueCode,
      now
    ]);

    // Mark one-time invitation code as Used
    if (isInviteOnlyRole && invitesSheet && inviteRowNum > 0) {
      invitesSheet.getRange(inviteRowNum, 5).setValue('Used');
      invitesSheet.getRange(inviteRowNum, 7).setValue(uniqueCode);
      invitesSheet.getRange(inviteRowNum, 8).setValue(now);
    }

    var sessionToken = createSession_(uniqueCode, 'member', '');

    return {
      success: true,
      code: uniqueCode,
      status: initialStatus,
      token: sessionToken,
      member: {
        code: uniqueCode,
        type: roleType,
        status: initialStatus,
        name: name,
        phone: phone,
        email: sanitizeText_(data.email),
        district: district,
        constituency: constituency,
        block: sanitizeText_(data.block),
        panchayat: sanitizeText_(data.panchayat),
        village: sanitizeText_(data.village),
        politicalPartyMember: politicalPartyMember,
        politicalPartyName: politicalPartyName,
        details: detailsObj,
        photo: detailsObj.photo || '',
        joinDate: now
      },
      roleTargets: getRoleTargetsConfig_(),
      message: isPresidentReservedInvite
        ? 'Founding President profile registered and pre-approved! Your OSD ID is ' + uniqueCode + '.'
        : 'Application submitted! Your OSD code is ' + uniqueCode + '. Status: Pending admin approval.'
    };
  } finally {
    lock.releaseLock();
  }
}

function handleLogin_(data) {
  var phone    = normalizePhone_(data.phone);
  var password = String(data.password || '');

  if (phone.length !== 10 || !password) {
    return { success: false, error: 'Mobile number and password are required.' };
  }

  if (checkRateLimit_('login', phone)) {
    return { success: false, error: 'Too many failed login attempts. Please wait 15 minutes before trying again.' };
  }

  var ss      = SpreadsheetApp.getActiveSpreadsheet();
  var accSheet = ss.getSheetByName(TABS.ACCOUNTS);
  var accData = accSheet.getDataRange().getValues();
  var memberCode = null;

  for (var i = 1; i < accData.length; i++) {
    if (normalizePhone_(accData[i][0]) === phone) {
      var check = verifyPasswordDetailed_(password, String(accData[i][1] || ''));
      if (!check.valid) {
        recordFailedAttempt_('login', phone);
        return { success: false, error: 'Incorrect password.' };
      }
      if (check.needsUpgrade) {
        accSheet.getRange(i + 1, 2).setValue(hashPasswordSalted_(password));
      }
      memberCode = String(accData[i][2]).trim();
      break;
    }
  }

  if (!memberCode) {
    recordFailedAttempt_('login', phone);
    return { success: false, error: 'No account found for this mobile number.' };
  }

  clearRateLimit_('login', phone);

  var member = findPersonByCode_(memberCode);
  if (!member) {
    return { success: false, error: 'Member profile record not found.' };
  }

  var sessionToken = createSession_(memberCode, 'member', '');

  return {
    success: true,
    token: sessionToken,
    member: member,
    roleTargets: getRoleTargetsConfig_()
  };
}

function handleLogout_(token) {
  if (!token) return { success: true, message: 'Logged out.' };
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss    = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(TABS.SESSIONS);
    var rows  = sheet.getDataRange().getValues();
    for (var i = rows.length - 1; i >= 1; i--) {
      if (String(rows[i][0]).trim() === String(token).trim()) {
        sheet.deleteRow(i + 1);
      }
    }
    return { success: true, message: 'Session ended successfully.' };
  } finally {
    lock.releaseLock();
  }
}

function handleGetMyProfile_(token) {
  var session = validateSession_(token, ['member']);
  if (!session) return { success: false, error: 'Unauthorized or expired session.' };

  var member = findPersonByCode_(session.userId);
  if (!member) return { success: false, error: 'Profile not found.' };

  return {
    success: true,
    member: member,
    roleTargets: getRoleTargetsConfig_()
  };
}

function handleUpdateMyProfile_(token, data) {
  var session = validateSession_(token, ['member']);
  if (!session) return { success: false, error: 'Unauthorized or expired session.' };

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss    = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(TABS.PEOPLE);
    var rows  = sheet.getDataRange().getValues();

    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][0]).trim() === session.userId) {
        var rowNum = i + 1;
        var currentDetails = safeParseJson_(rows[i][11]);

        if (data.email !== undefined)     sheet.getRange(rowNum, 6).setValue(sanitizeSheetCell_(sanitizeText_(data.email)));
        if (data.block !== undefined)     sheet.getRange(rowNum, 9).setValue(sanitizeSheetCell_(sanitizeText_(data.block)));
        if (data.panchayat !== undefined) sheet.getRange(rowNum, 10).setValue(sanitizeSheetCell_(sanitizeText_(data.panchayat)));
        if (data.village !== undefined)   sheet.getRange(rowNum, 11).setValue(sanitizeSheetCell_(sanitizeText_(data.village)));

        if (data.occupation !== undefined) currentDetails.occupation = sanitizeText_(data.occupation);
        if (data.skills !== undefined)     currentDetails.skills     = sanitizeText_(data.skills);
        if (data.reason !== undefined)     currentDetails.reason     = sanitizeText_(data.reason);
        if (data.dob !== undefined && sanitizeText_(data.dob)) {
          currentDetails.dob = sanitizeText_(data.dob);
        }
        if (data.voterLast4 !== undefined && sanitizeText_(data.voterLast4)) {
          currentDetails.voterLast4 = sanitizeText_(data.voterLast4).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(-4);
        }
        if (data.workingProfessionalDeclaration !== undefined) {
          currentDetails.workingProfessionalDeclaration = Boolean(data.workingProfessionalDeclaration);
        }
        if (data.transferConsent !== undefined) {
          currentDetails.transferConsent = Boolean(data.transferConsent);
        }
        if (data.photo !== undefined) {
          currentDetails.photo = String(data.photo || '');
        }
        if (data.requestedRole !== undefined) {
          currentDetails.requestedRole = sanitizeText_(data.requestedRole);
        }
        if (data.roleChangeReason !== undefined) {
          currentDetails.roleChangeReason = sanitizeText_(data.roleChangeReason);
        }
        if (data.roleChangeStatus !== undefined) {
          currentDetails.roleChangeStatus = sanitizeText_(data.roleChangeStatus);
        }
        if (data.roleChangeDate !== undefined) {
          currentDetails.roleChangeDate = sanitizeText_(data.roleChangeDate);
        }

        sheet.getRange(rowNum, 12).setValue(JSON.stringify(currentDetails));
        sheet.getRange(rowNum, 15).setValue(new Date().toISOString());

        return {
          success: true,
          member: findPersonByCode_(session.userId),
          message: 'Profile updated successfully.'
        };
      }
    }
    return { success: false, error: 'Member record not found.' };
  } finally {
    lock.releaseLock();
  }
}

function handleLogWork_(token, data) {
  var session = validateSession_(token, ['member']);
  if (!session) return { success: false, error: 'Unauthorized or expired session.' };

  var activity = sanitizeText_(data.activity);
  if (!activity) return { success: false, error: 'Activity description is required.' };

  var member = findPersonByCode_(session.userId);
  if (!member) return { success: false, error: 'Member profile not found.' };

  var category = normalizeWorkCategory_(data.category, activity);
  var count = Math.max(1, parseInt(data.count, 10) || 1);

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss           = SpreadsheetApp.getActiveSpreadsheet();
    var workSheet    = ss.getSheetByName(TABS.WORK_LOGS);
    var id           = Utilities.getUuid();
    var loggedAt     = new Date().toISOString();
    var dateStr      = sanitizeText_(data.date) || loggedAt.slice(0, 10);
    var hours        = Number(data.hours) || 0;
    var district     = sanitizeText_(data.district) || member.district;
    var constituency = sanitizeText_(data.constituency) || member.constituency;
    var notes        = sanitizeText_(data.notes);

    workSheet.appendRow([
      id,
      member.code,
      sanitizeSheetCell_(member.name),
      dateStr,
      hours,
      sanitizeSheetCell_(activity),
      sanitizeSheetCell_(district),
      sanitizeSheetCell_(constituency),
      sanitizeSheetCell_(notes),
      loggedAt,
      category,
      count
    ]);

    return {
      success: true,
      workLog: {
        id: id,
        code: member.code,
        name: member.name,
        date: dateStr,
        hours: hours,
        activity: activity,
        district: district,
        constituency: constituency,
        notes: notes,
        loggedAt: loggedAt,
        category: category,
        count: count
      },
      message: 'Work activity logged successfully.'
    };
  } finally {
    lock.releaseLock();
  }
}

function handleGetMyWorkLogs_(token) {
  var session = validateSession_(token, ['member']);
  if (!session) return { success: false, error: 'Unauthorized or expired session.' };

  var ss   = SpreadsheetApp.getActiveSpreadsheet();
  var rows = ss.getSheetByName(TABS.WORK_LOGS).getDataRange().getValues();
  var logs = [];

  for (var i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][1]).trim() === session.userId) {
      var activityStr = String(rows[i][5] || '');
      var cat = normalizeWorkCategory_(rows[i][10], activityStr);
      var cnt = Math.max(1, parseInt(rows[i][11], 10) || 1);
      logs.push({
        id:           String(rows[i][0]),
        code:         String(rows[i][1]),
        name:         String(rows[i][2]),
        date:         formatCellDate_(rows[i][3]),
        hours:        Number(rows[i][4]) || 0,
        activity:     activityStr,
        district:     String(rows[i][6]),
        constituency: String(rows[i][7]),
        notes:        String(rows[i][8]),
        loggedAt:     formatCellIso_(rows[i][9]),
        category:     cat,
        count:        cnt
      });
    }
  }

  return {
    success: true,
    total: logs.length,
    workLogs: logs,
    roleTargets: getRoleTargetsConfig_()
  };
}

function handleGetPublicNews_() {
  var ss        = SpreadsheetApp.getActiveSpreadsheet();
  var newsSheet = ss.getSheetByName(TABS.NEWS);
  var newsRows  = newsSheet ? newsSheet.getDataRange().getValues() : [];
  var news      = [];

  for (var i = newsRows.length - 1; i >= 1; i--) {
    var pub = newsRows[i][7];
    if (pub === true || String(pub).toLowerCase() === 'true' || pub === 1) {
      news.push({
        id:        String(newsRows[i][0]),
        dateEn:    String(newsRows[i][1]),
        titleEn:   String(newsRows[i][2]),
        bodyEn:    String(newsRows[i][3]),
        titleOr:   String(newsRows[i][4]),
        bodyOr:    String(newsRows[i][5]),
        category:  String(newsRows[i][6] || 'Announcement'),
        createdAt: formatCellIso_(newsRows[i][9])
      });
    }
  }

  // Real aggregated movement metrics from People sheet (deduplicated by unique code)
  var peopleRows = ss.getSheetByName(TABS.PEOPLE).getDataRange().getValues();
  var totalMembers = 0;
  var approvedMembers = 0;
  var activeDistrictsSet = {};
  var activeConstituenciesSet = {};
  var seenCodes = {};

  for (var j = 1; j < peopleRows.length; j++) {
    var code = String(peopleRows[j][0]).trim();
    if (!code || seenCodes[code]) continue;
    seenCodes[code] = true;
    totalMembers++;
    var status = String(peopleRows[j][2]).trim();
    var dist   = String(peopleRows[j][6]).trim();
    var consti = String(peopleRows[j][7]).trim();

    if (status === 'Approved') {
      approvedMembers++;
    }
    if (dist && status !== 'Rejected' && status !== 'Inactive') {
      activeDistrictsSet[dist] = true;
    }
    if (consti && status !== 'Rejected' && status !== 'Inactive') {
      activeConstituenciesSet[dist + '|' + consti] = true;
    }
  }

  return {
    success: true,
    news: news,
    circulars: getCircularsList_(ss),
    appConfig: getAppConfigSettings_(ss),
    roleTargets: getRoleTargetsConfig_(),
    stats: {
      totalMembers: totalMembers,
      approvedMembers: approvedMembers,
      activeDistricts: Object.keys(activeDistrictsSet).length,
      activeConstituencies: Object.keys(activeConstituenciesSet).length
    }
  };
}

// ============================================================================
// 4. ADMIN HANDLERS (9 Actions - Token Verified + Audit Logged)
// ============================================================================

function handleAdminLogin_(data) {
  var username = sanitizeText_(data.username);
  var password = String(data.password || '');

  if (!username || !password) {
    return { success: false, error: 'Username and password are required.' };
  }

  var rateKey = username.toLowerCase();
  if (checkRateLimit_('adminLogin', rateKey)) {
    return { success: false, error: 'Too many failed admin login attempts. Please wait 15 minutes before trying again.' };
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var adminSheet = ss.getSheetByName(TABS.ADMIN_USERS);
  if (!adminSheet) {
    return { success: false, error: 'AdminUsers sheet tab not found. Please run setupSheets() in Apps Script.' };
  }

  var rows = adminSheet.getDataRange().getValues();
  if (rows.length <= 1) {
    return { success: false, error: 'No admin user configured in AdminUsers sheet. Please run updateAdminCredentials().' };
  }

  for (var i = 1; i < rows.length; i++) {
    var rowUser = String(rows[i][0]).trim();
    if (rowUser.toLowerCase() === rateKey) {
      var storedHash = String(rows[i][1] || '').trim();
      var check = verifyPasswordDetailed_(password, storedHash);
      if (!check.valid) {
        recordFailedAttempt_('adminLogin', rateKey);
        appendAuditLog_(username, 'unknown', 'adminLoginFailed', username, 'Invalid password attempt');
        return { success: false, error: 'Invalid admin credentials.' };
      }

      if (check.needsUpgrade) {
        adminSheet.getRange(i + 1, 2).setValue(hashPasswordSalted_(password));
      }
      clearRateLimit_('adminLogin', rateKey);

      var role             = String(rows[i][2] || 'super_admin').trim().toLowerCase();
      var assignedDistrict = String(rows[i][3] || '').trim();
      var sessionToken     = createSession_(rowUser, role, assignedDistrict);

      appendAuditLog_(
        rowUser,
        role,
        'adminLogin',
        rowUser,
        'Admin authenticated' + (assignedDistrict ? ' (District: ' + assignedDistrict + ')' : ' (All Districts)')
      );

      return {
        success: true,
        token: sessionToken,
        adminToken: sessionToken,
        sessionToken: sessionToken,
        admin: {
          username: rowUser,
          role: role,
          assignedDistrict: assignedDistrict
        },
        user: {
          username: rowUser,
          role: role,
          assignedDistrict: assignedDistrict
        }
      };
    }
  }

  recordFailedAttempt_('adminLogin', rateKey);
  return { success: false, error: 'Admin user not found. Please check username or run updateAdminCredentials().' };
}

function handleAdminListApplications_(token, data) {
  var admin = requireAdmin_(token);
  if (!admin) return { success: false, error: 'Admin authorization required.' };

  var statusFilter   = sanitizeText_(data.status);
  var typeFilter     = sanitizeText_(data.type || data.category);
  var districtFilter = admin.role === 'district_admin'
    ? admin.assignedDistrict
    : sanitizeText_(data.district);
  var search         = sanitizeText_(data.search).toLowerCase();

  var ss   = SpreadsheetApp.getActiveSpreadsheet();
  var rows = ss.getSheetByName(TABS.PEOPLE).getDataRange().getValues();
  var monthPrefix = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM');
  var monthlyProgressMap = getMonthlyWorkProgressMap_(ss, monthPrefix);
  var applications = [];

  for (var i = rows.length - 1; i >= 1; i--) {
    var person = rowToPerson_(rows[i]);
    if (!person.code) continue;

    if (districtFilter && person.district.toLowerCase() !== districtFilter.toLowerCase()) {
      continue;
    }
    if (statusFilter && statusFilter !== 'All' && person.status !== statusFilter) {
      continue;
    }
    if (typeFilter && typeFilter !== 'All' && person.type !== typeFilter) {
      continue;
    }
    if (search) {
      var haystack = (
        person.code + ' ' + person.name + ' ' + person.phone + ' ' +
        person.district + ' ' + person.constituency + ' ' + person.type + ' ' +
        (person.politicalPartyName || '')
      ).toLowerCase();
      if (haystack.indexOf(search) === -1) continue;
    }

    person.monthlyProgress = monthlyProgressMap[person.code] || {
      membersAdded: 0,
      socialWork: 0,
      meetings: 0,
      totalLogs: 0
    };
    applications.push(person);
  }

  return {
    success: true,
    scope: admin.role === 'district_admin' ? admin.assignedDistrict : 'ALL_DISTRICTS',
    total: applications.length,
    currentMonth: monthPrefix,
    roleTargets: getRoleTargetsConfig_(),
    applications: applications
  };
}

function handleAdminGetApplication_(token, data) {
  var admin = requireAdmin_(token);
  if (!admin) return { success: false, error: 'Admin authorization required.' };

  var code = sanitizeText_(data.code);
  if (!code) return { success: false, error: 'Member code is required.' };

  var person = findPersonByCode_(code);
  if (!person) return { success: false, error: 'Application not found for code: ' + code };

  if (!canAdminAccessDistrict_(admin, person.district)) {
    return { success: false, error: 'Access denied: Applicant is outside your assigned district.' };
  }

  var ss       = SpreadsheetApp.getActiveSpreadsheet();
  var workRows = ss.getSheetByName(TABS.WORK_LOGS).getDataRange().getValues();
  var workLogs = [];
  var monthPrefix = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM');
  var monthlyProgress = { membersAdded: 0, socialWork: 0, meetings: 0, totalLogs: 0 };

  for (var i = workRows.length - 1; i >= 1; i--) {
    if (String(workRows[i][1]).trim() === code) {
      var dateStr = formatCellDate_(workRows[i][3]);
      var loggedIso = formatCellIso_(workRows[i][9]);
      var activityStr = String(workRows[i][5] || '');
      var cat = normalizeWorkCategory_(workRows[i][10], activityStr);
      var cnt = Math.max(1, parseInt(workRows[i][11], 10) || 1);

      var logMonth = (dateStr && dateStr.length >= 7) ? dateStr.slice(0, 7) : (loggedIso ? loggedIso.slice(0, 7) : '');
      if (logMonth === monthPrefix) {
        monthlyProgress[cat] = (monthlyProgress[cat] || 0) + cnt;
        monthlyProgress.totalLogs++;
      }

      workLogs.push({
        id:           String(workRows[i][0]),
        date:         dateStr,
        hours:        Number(workRows[i][4]) || 0,
        activity:     activityStr,
        constituency: String(workRows[i][7]),
        notes:        String(workRows[i][8]),
        loggedAt:     loggedIso,
        category:     cat,
        count:        cnt
      });
    }
  }

  person.monthlyProgress = monthlyProgress;

  return {
    success: true,
    application: person,
    workLogs: workLogs,
    monthlyProgress: monthlyProgress,
    currentMonth: monthPrefix,
    roleTargets: getRoleTargetsConfig_()
  };
}

function handleAdminUpdateStatus_(token, data) {
  var admin = requireAdmin_(token);
  if (!admin) return { success: false, error: 'Admin authorization required.' };

  var code       = sanitizeText_(data.code);
  var newStatus  = sanitizeText_(data.status || data.newStatus);
  var adminNotes = data.adminNotes !== undefined ? sanitizeText_(data.adminNotes) : null;

  if (!code) return { success: false, error: 'Member code is required.' };
  if (VALID_STATUSES.indexOf(newStatus) === -1) {
    return { success: false, error: 'Invalid status. Allowed: ' + VALID_STATUSES.join(', ') };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss    = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(TABS.PEOPLE);
    var rows  = sheet.getDataRange().getValues();

    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][0]).trim() === code) {
        var district = String(rows[i][6]).trim();
        if (!canAdminAccessDistrict_(admin, district)) {
          return { success: false, error: 'Access denied: Applicant is outside your assigned district.' };
        }

        var oldStatus = String(rows[i][2]).trim();
        var rowNum    = i + 1;
        var now       = new Date().toISOString();

        sheet.getRange(rowNum, 3).setValue(newStatus);
        if (adminNotes !== null) {
          sheet.getRange(rowNum, 13).setValue(sanitizeSheetCell_(adminNotes));
        }
        sheet.getRange(rowNum, 15).setValue(now);

        appendAuditLog_(
          admin.userId,
          admin.role,
          'adminUpdateStatus',
          code,
          'Status changed: ' + oldStatus + ' -> ' + newStatus + (adminNotes ? ' | Notes: ' + adminNotes : '')
        );

        return {
          success: true,
          application: findPersonByCode_(code),
          message: 'Status for ' + code + ' updated to ' + newStatus + '.'
        };
      }
    }
    return { success: false, error: 'Member code not found: ' + code };
  } finally {
    lock.releaseLock();
  }
}

function handleAdminChangeCategory_(token, data) {
  var admin = requireAdmin_(token);
  if (!admin) return { success: false, error: 'Admin authorization required.' };

  var code        = sanitizeText_(data.code);
  var newCategory = sanitizeText_(data.newCategory || data.category || data.type).toUpperCase();
  var adminNotes  = data.adminNotes !== undefined ? sanitizeText_(data.adminNotes) : null;

  if (!code) return { success: false, error: 'Member code is required.' };
  if (ALL_ROLES.indexOf(newCategory) === -1) {
    return { success: false, error: 'Invalid category. Allowed: ' + ALL_ROLES.join(', ') };
  }
  if (newCategory === 'OSD-AC' && admin.role !== 'super_admin') {
    return { success: false, error: 'Only super_admin can appoint members to the Advisory Council (OSD-AC).' };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss    = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(TABS.PEOPLE);
    var rows  = sheet.getDataRange().getValues();

    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][0]).trim() === code) {
        var district = String(rows[i][6]).trim();
        if (!canAdminAccessDistrict_(admin, district)) {
          return { success: false, error: 'Access denied: Member is outside your assigned district.' };
        }

        var oldCategory = String(rows[i][1]).trim();
        var rowNum      = i + 1;
        var now         = new Date().toISOString();

        sheet.getRange(rowNum, 2).setValue(newCategory);
        if (data.approveIfPromoting === true || newCategory === 'OSD-AC') {
          sheet.getRange(rowNum, 3).setValue('Approved');
        }
        var currentDetails = safeParseJson_(rows[i][11]);
        if (currentDetails && (currentDetails.requestedRole || currentDetails.roleChangeStatus)) {
          delete currentDetails.requestedRole;
          currentDetails.roleChangeStatus = 'Approved';
          sheet.getRange(rowNum, 12).setValue(JSON.stringify(currentDetails));
        }
        if (adminNotes !== null) {
          sheet.getRange(rowNum, 13).setValue(sanitizeSheetCell_(adminNotes));
        }
        sheet.getRange(rowNum, 15).setValue(now);

        appendAuditLog_(
          admin.userId,
          admin.role,
          'adminChangeCategory',
          code,
          'Category changed: ' + oldCategory + ' -> ' + newCategory + (adminNotes ? ' | Notes: ' + adminNotes : '')
        );

        return {
          success: true,
          application: findPersonByCode_(code),
          message: 'Category for ' + code + ' updated to ' + newCategory + '.'
        };
      }
    }
    return { success: false, error: 'Member code not found: ' + code };
  } finally {
    lock.releaseLock();
  }
}

function handleAdminOrgSummary_(token) {
  var admin = requireAdmin_(token);
  if (!admin) return { success: false, error: 'Admin authorization required.' };

  var ss   = SpreadsheetApp.getActiveSpreadsheet();
  var rows = ss.getSheetByName(TABS.PEOPLE).getDataRange().getValues();

  var totals = {
    total: 0,
    approved: 0,
    pending: 0,
    underVerification: 0,
    moreInfoRequired: 0,
    rejected: 0,
    inactive: 0,
    eciEligibleApproved: 0,
    eciEligibleTotal: 0
  };
  var districts = {};
  var activeDistrictsCount = 0;
  var seenCodes = {};

  for (var i = 1; i < rows.length; i++) {
    var person = rowToPerson_(rows[i]);
    if (!person.code || seenCodes[person.code]) continue;
    seenCodes[person.code] = true;

    var status       = person.status;
    var district     = person.district || 'Unassigned';
    var constituency = person.constituency || 'Unassigned';

    if (!canAdminAccessDistrict_(admin, district)) continue;

    totals.total++;
    if (status === 'Approved')                totals.approved++;
    else if (status === 'Pending')            totals.pending++;
    else if (status === 'Under Verification') totals.underVerification++;
    else if (status === 'More Info Required') totals.moreInfoRequired++;
    else if (status === 'Rejected')           totals.rejected++;
    else if (status === 'Inactive')           totals.inactive++;

    if (person.politicalPartyMember === 'No') {
      totals.eciEligibleTotal++;
      if (status === 'Approved') {
        totals.eciEligibleApproved++;
      }
    }

    if (!districts[district]) {
      districts[district] = { total: 0, approved: 0, pending: 0, constituencies: {} };
    }
    districts[district].total++;
    if (status === 'Approved') districts[district].approved++;
    if (status === 'Pending' || status === 'Under Verification') districts[district].pending++;

    if (!districts[district].constituencies[constituency]) {
      districts[district].constituencies[constituency] = { total: 0, approved: 0, pending: 0 };
    }
    districts[district].constituencies[constituency].total++;
    if (status === 'Approved') districts[district].constituencies[constituency].approved++;
    if (status === 'Pending' || status === 'Under Verification') {
      districts[district].constituencies[constituency].pending++;
    }
  }

  Object.keys(districts).forEach(function (d) {
    if (d !== 'Unassigned' && districts[d].total > 0) {
      activeDistrictsCount++;
    }
  });

  return {
    success: true,
    scope: admin.role === 'district_admin' ? admin.assignedDistrict : 'ALL_DISTRICTS',
    activeDistricts: activeDistrictsCount,
    totals: totals,
    districts: districts,
    roleTargets: getRoleTargetsConfig_()
  };
}

function handleGetRoleTargets_() {
  return {
    success: true,
    roleTargets: getRoleTargetsConfig_()
  };
}

function handleAdminUpdateRoleTargets_(token, data) {
  var admin = requireAdmin_(token);
  if (!admin) return { success: false, error: 'Admin authorization required.' };
  if (admin.role !== 'super_admin') {
    return { success: false, error: 'Only super_admin can customize role monthly targets.' };
  }

  var incoming = (data && data.roleTargets && typeof data.roleTargets === 'object') ? data.roleTargets : null;
  if (!incoming) {
    return { success: false, error: 'Invalid roleTargets payload.' };
  }

  var merged = getRoleTargetsConfig_();
  ALL_ROLES.forEach(function (roleCode) {
    if (incoming[roleCode] && typeof incoming[roleCode] === 'object') {
      var r = incoming[roleCode];
      merged[roleCode] = {
        membersAdded: Math.max(0, parseInt(r.membersAdded, 10) || 0),
        socialWork:   Math.max(0, parseInt(r.socialWork, 10) || 0),
        meetings:     Math.max(0, parseInt(r.meetings, 10) || 0)
      };
    }
  });

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var settingsSheet = ss.getSheetByName(TABS.SETTINGS);
    var rows = settingsSheet.getDataRange().getValues();
    var now = new Date().toISOString();
    var jsonStr = JSON.stringify(merged);
    var updated = false;

    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][0]).trim() === 'roleTargetsJSON') {
        settingsSheet.getRange(i + 1, 2).setValue(jsonStr);
        settingsSheet.getRange(i + 1, 3).setValue(now);
        updated = true;
        break;
      }
    }
    if (!updated) {
      settingsSheet.appendRow(['roleTargetsJSON', jsonStr, now]);
    }

    appendAuditLog_(
      admin.userId,
      admin.role,
      'adminUpdateRoleTargets',
      'roleTargetsJSON',
      'Updated role monthly targets configuration'
    );

    return {
      success: true,
      roleTargets: merged,
      message: 'Role monthly targets updated successfully.'
    };
  } finally {
    lock.releaseLock();
  }
}

// ----------------------------------------------------------------------------
// INVITATION CODE MANAGEMENT (Founding Circle OSD-FC & Advisory Council OSD-AC)
// ----------------------------------------------------------------------------

function getOrInitInvitesSheet_(ss) {
  var sheet = ss.getSheetByName(TABS.INVITES);
  if (!sheet || sheet.getLastRow() === 0) {
    initTab_(ss, TABS.INVITES, [
      'inviteCode', 'roleCode', 'inviteeName', 'inviteePhone',
      'status', 'createdAt', 'usedByCode', 'usedAt'
    ]);
    sheet = ss.getSheetByName(TABS.INVITES);
    sheet.getRange('D:D').setNumberFormat('@');
  }
  return sheet;
}

function generateUniqueInviteCode_(roleCode, existingCodesMap) {
  var prefix = (roleCode === 'OSD-AC') ? 'AC-' : 'FC-';
  // Unambiguous uppercase alphanumeric charset (excludes 0/O, 1/I/L)
  var chars = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  for (var attempt = 0; attempt < 50; attempt++) {
    var suffix = '';
    for (var i = 0; i < 4; i++) {
      suffix += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    var candidate = prefix + suffix;
    if (!existingCodesMap[candidate]) {
      return candidate;
    }
  }
  // Fallback 6-char suffix if needed
  var extra = '';
  for (var j = 0; j < 6; j++) {
    extra += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return prefix + extra;
}

function rowToInvite_(row) {
  var rawPhone = String(row[3] || '').trim().replace(/^'+/, '');
  return {
    inviteCode:   String(row[0] || '').trim().toUpperCase(),
    roleCode:     String(row[1] || '').trim().toUpperCase(),
    inviteeName:  String(row[2] || '').trim(),
    inviteePhone: rawPhone,
    status:       String(row[4] || '').trim(),
    createdAt:    formatCellIso_(row[5]),
    usedByCode:   String(row[6] || '').trim(),
    usedAt:       formatCellIso_(row[7])
  };
}

function handleValidateInvite_(data) {
  var inviteCode = sanitizeText_(data && data.inviteCode).toUpperCase();
  if (!inviteCode) {
    return {
      success: true,
      ok: true,
      valid: false,
      message: 'Invalid or already used invitation code.'
    };
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(TABS.INVITES);
  if (!sheet) {
    return {
      success: true,
      ok: true,
      valid: false,
      message: 'Invalid or already used invitation code.'
    };
  }

  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    var inv = rowToInvite_(rows[i]);
    if (inv.inviteCode === inviteCode) {
      if (inv.status === 'Active' && INVITATION_ONLY_ROLES.indexOf(inv.roleCode) !== -1) {
        return {
          success: true,
          ok: true,
          valid: true,
          inviteCode: inv.inviteCode,
          roleCode: inv.roleCode,
          inviteeName: inv.inviteeName
        };
      }
      return {
        success: true,
        ok: true,
        valid: false,
        message: 'Invalid or already used invitation code.'
      };
    }
  }

  return {
    success: true,
    ok: true,
    valid: false,
    message: 'Invalid or already used invitation code.'
  };
}

function handleAdminCreateInvite_(token, data) {
  var admin = requireAdmin_(token);
  if (!admin) return { success: false, error: 'Admin authorization required.' };

  var roleCode     = sanitizeText_(data && data.roleCode).toUpperCase();
  var inviteeName  = sanitizeText_(data && data.inviteeName);
  var inviteePhone = normalizePhone_(data && data.inviteePhone);

  if (roleCode !== 'OSD-FC' && roleCode !== 'OSD-AC') {
    return { success: false, error: 'Invalid roleCode. Allowed invitation roles: OSD-FC, OSD-AC.' };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = getOrInitInvitesSheet_(ss);
    var rows = sheet.getDataRange().getValues();
    var existingMap = {};
    for (var i = 1; i < rows.length; i++) {
      var codeKey = String(rows[i][0] || '').trim().toUpperCase();
      if (codeKey) existingMap[codeKey] = true;
    }

    var inviteCode = generateUniqueInviteCode_(roleCode, existingMap);
    var now = new Date().toISOString();

    sheet.appendRow([
      inviteCode,
      roleCode,
      sanitizeSheetCell_(inviteeName),
      inviteePhone ? ("'" + inviteePhone) : '',
      'Active',
      now,
      '',
      ''
    ]);

    appendAuditLog_(
      admin.userId,
      admin.role,
      'adminCreateInvite',
      inviteCode,
      'Created ' + roleCode + ' invite' + (inviteeName ? ' for ' + inviteeName : '')
    );

    return {
      success: true,
      ok: true,
      invite: {
        inviteCode: inviteCode,
        roleCode: roleCode,
        inviteeName: inviteeName,
        inviteePhone: inviteePhone,
        status: 'Active',
        createdAt: now,
        usedByCode: '',
        usedAt: ''
      }
    };
  } finally {
    lock.releaseLock();
  }
}

function handleAdminListInvites_(token, data) {
  var admin = requireAdmin_(token);
  if (!admin) return { success: false, error: 'Admin authorization required.' };

  var limit = Math.min(parseInt((data && data.limit), 10) || 100, 300);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = getOrInitInvitesSheet_(ss);
  var rows = sheet.getDataRange().getValues();
  var invites = [];

  for (var i = rows.length - 1; i >= 1 && invites.length < limit; i--) {
    var inv = rowToInvite_(rows[i]);
    if (!inv.inviteCode) continue;
    invites.push(inv);
  }

  return {
    success: true,
    ok: true,
    total: invites.length,
    invites: invites
  };
}

function handleAdminRevokeInvite_(token, data) {
  var admin = requireAdmin_(token);
  if (!admin) return { success: false, error: 'Admin authorization required.' };

  var inviteCode = sanitizeText_(data && data.inviteCode).toUpperCase();
  if (!inviteCode) return { success: false, error: 'inviteCode is required.' };

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = getOrInitInvitesSheet_(ss);
    var rows = sheet.getDataRange().getValues();

    for (var i = 1; i < rows.length; i++) {
      var inv = rowToInvite_(rows[i]);
      if (inv.inviteCode === inviteCode) {
        if (inv.status !== 'Active') {
          return { success: false, error: 'Cannot revoke invite with status: ' + inv.status };
        }
        var rowNum = i + 1;
        sheet.getRange(rowNum, 5).setValue('Revoked');

        appendAuditLog_(
          admin.userId,
          admin.role,
          'adminRevokeInvite',
          inviteCode,
          'Revoked ' + inv.roleCode + ' invitation code'
        );

        inv.status = 'Revoked';
        return {
          success: true,
          ok: true,
          invite: inv,
          message: 'Invitation code ' + inviteCode + ' revoked.'
        };
      }
    }
    return { success: false, error: 'Invitation code not found: ' + inviteCode };
  } finally {
    lock.releaseLock();
  }
}

function handleAdminExport_(token, data) {
  var admin = requireAdmin_(token);
  if (!admin) return { success: false, error: 'Admin authorization required.' };

  var statusFilter   = sanitizeText_(data.status);
  var districtFilter = admin.role === 'district_admin'
    ? admin.assignedDistrict
    : sanitizeText_(data.district);

  var ss   = SpreadsheetApp.getActiveSpreadsheet();
  var rows = ss.getSheetByName(TABS.PEOPLE).getDataRange().getValues();

  var headers = [
    'Code', 'Category', 'Status', 'Name', 'Phone', 'Email',
    'District', 'Constituency', 'Block', 'Panchayat', 'Village',
    'Occupation', 'Skills', 'PoliticalPartyMember', 'PoliticalPartyName',
    'WorkingProfessionalDecl', 'TransferConsent',
    'AdminNotes', 'JoinDate', 'UpdatedAt'
  ];

  var csvLines = [headers.map(csvEscape_).join(',')];
  var count = 0;

  for (var i = 1; i < rows.length; i++) {
    var p = rowToPerson_(rows[i]);
    if (!p.code) continue;
    if (districtFilter && p.district.toLowerCase() !== districtFilter.toLowerCase()) continue;
    if (statusFilter && statusFilter !== 'All' && p.status !== statusFilter) continue;

    var d = p.details || {};
    var line = [
      p.code, p.type, p.status, p.name, p.phone, p.email,
      p.district, p.constituency, p.block, p.panchayat, p.village,
      d.occupation || '',
      d.skills || '',
      p.politicalPartyMember || '',
      p.politicalPartyName || '',
      d.workingProfessionalDeclaration ? 'Yes' : 'No',
      d.transferConsent ? 'Yes' : 'No',
      p.adminNotes,
      p.joinDate,
      p.updatedAt
    ].map(csvEscape_).join(',');

    csvLines.push(line);
    count++;
  }

  appendAuditLog_(
    admin.userId,
    admin.role,
    'adminExport',
    districtFilter || 'ALL',
    'Exported ' + count + ' records to CSV (statusFilter=' + (statusFilter || 'All') + ')'
  );

  return {
    success: true,
    rowCount: count,
    filename: 'OSD_Members_' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd') + '.csv',
    csv: csvLines.join('\n')
  };
}

function handleAdminAddNews_(token, data) {
  var admin = requireAdmin_(token);
  if (!admin) return { success: false, error: 'Admin authorization required.' };

  var titleEn   = sanitizeText_(data.titleEn || data.title);
  var bodyEn    = sanitizeText_(data.bodyEn || data.body);
  var titleOr   = sanitizeText_(data.titleOr) || titleEn;
  var bodyOr    = sanitizeText_(data.bodyOr) || bodyEn;
  var category  = sanitizeText_(data.category) || 'Announcement';
  var published = data.published !== false;

  if (!titleEn || !bodyEn) {
    return { success: false, error: 'Headline and content are required.' };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss     = SpreadsheetApp.getActiveSpreadsheet();
    var sheet  = ss.getSheetByName(TABS.NEWS);
    var id     = Utilities.getUuid();
    var now    = new Date().toISOString();
    var dateEn = sanitizeText_(data.dateEn) ||
      Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'MMMM dd, yyyy');

    sheet.appendRow([
      id,
      dateEn,
      sanitizeSheetCell_(titleEn),
      sanitizeSheetCell_(bodyEn),
      sanitizeSheetCell_(titleOr),
      sanitizeSheetCell_(bodyOr),
      sanitizeSheetCell_(category),
      published,
      admin.userId,
      now
    ]);

    appendAuditLog_(
      admin.userId,
      admin.role,
      'adminAddNews',
      id,
      'Published news: ' + titleEn
    );

    return {
      success: true,
      news: {
        id: id,
        dateEn: dateEn,
        titleEn: titleEn,
        bodyEn: bodyEn,
        titleOr: titleOr,
        bodyOr: bodyOr,
        category: category,
        published: published,
        createdBy: admin.userId,
        createdAt: now
      },
      message: 'Announcement published successfully.'
    };
  } finally {
    lock.releaseLock();
  }
}

function handleAdminListAuditLog_(token, data) {
  var admin = requireAdmin_(token);
  if (!admin) return { success: false, error: 'Admin authorization required.' };

  var limit        = Math.min(parseInt(data.limit, 10) || 100, 500);
  var actionFilter = sanitizeText_(data.actionFilter);

  var ss      = SpreadsheetApp.getActiveSpreadsheet();
  var rows    = ss.getSheetByName(TABS.AUDIT_LOG).getDataRange().getValues();
  var entries = [];

  for (var i = rows.length - 1; i >= 1 && entries.length < limit; i--) {
    var actor = String(rows[i][1]).trim();
    var act   = String(rows[i][3]).trim();

    if (admin.role !== 'super_admin' && actor !== admin.userId) continue;
    if (actionFilter && act !== actionFilter) continue;

    entries.push({
      timestamp:     formatCellIso_(rows[i][0]),
      actorUsername: actor,
      actorRole:     String(rows[i][2]),
      action:        act,
      targetCode:    String(rows[i][4]),
      details:       String(rows[i][5])
    });
  }

  return { success: true, total: entries.length, auditLog: entries };
}

// ----------------------------------------------------------------------------
// CIRCULARS ("ବିଜ୍ଞପ୍ତି") & PASSWORD RESET HANDLERS
// ----------------------------------------------------------------------------

function getOrInitCircularsSheet_(ss) {
  var sheet = ss.getSheetByName(TABS.CIRCULARS);
  if (!sheet || sheet.getLastRow() === 0) {
    initTab_(ss, TABS.CIRCULARS, [
      'circularId', 'title', 'message', 'priority', 'createdAt', 'createdBy'
    ]);
    sheet = ss.getSheetByName(TABS.CIRCULARS);
  }
  return sheet;
}

function getCircularsList_(ss) {
  var sheet = ss.getSheetByName(TABS.CIRCULARS);
  if (!sheet || sheet.getLastRow() <= 1) return [];
  var rows = sheet.getDataRange().getValues();
  var list = [];
  for (var i = rows.length - 1; i >= 1; i--) {
    var cid = String(rows[i][0] || '').trim();
    if (!cid) continue;
    list.push({
      circularId: cid,
      title:      String(rows[i][1] || '').trim(),
      message:    String(rows[i][2] || '').trim(),
      priority:   String(rows[i][3] || 'Normal').trim(),
      createdAt:  formatCellIso_(rows[i][4]),
      createdBy:  String(rows[i][5] || '').trim()
    });
  }
  return list;
}

function handleGetCirculars_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  return {
    success: true,
    circulars: getCircularsList_(ss)
  };
}

function handleAdminPublishCircular_(token, data) {
  var admin = requireAdmin_(token);
  if (!admin) return { success: false, error: 'Admin authorization required.' };

  var title    = sanitizeText_(data && data.title);
  var message  = sanitizeText_(data && data.message);
  var rawPrio  = sanitizeText_(data && data.priority);
  var priority = (rawPrio === 'Urgent') ? 'Urgent' : 'Normal';

  if (!title || !message) {
    return { success: false, error: 'Circular title and message are required.' };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = getOrInitCircularsSheet_(ss);
    var circularId = 'CIR-' + Utilities.getUuid().slice(0, 8).toUpperCase();
    var now = new Date().toISOString();

    sheet.appendRow([
      circularId,
      sanitizeSheetCell_(title),
      sanitizeSheetCell_(message),
      priority,
      now,
      sanitizeSheetCell_(admin.userId)
    ]);

    appendAuditLog_(
      admin.userId,
      admin.role,
      'adminPublishCircular',
      circularId,
      'Published ' + priority + ' circular: ' + title
    );

    return {
      success: true,
      circular: {
        circularId: circularId,
        title: title,
        message: message,
        priority: priority,
        createdAt: now,
        createdBy: admin.userId
      },
      message: 'Circular published successfully.'
    };
  } finally {
    lock.releaseLock();
  }
}

function handleAdminDeleteCircular_(token, data) {
  var admin = requireAdmin_(token);
  if (!admin) return { success: false, error: 'Admin authorization required.' };

  var circularId = sanitizeText_(data && data.circularId);
  if (!circularId) return { success: false, error: 'circularId is required.' };

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = getOrInitCircularsSheet_(ss);
    var rows = sheet.getDataRange().getValues();
    for (var i = rows.length - 1; i >= 1; i--) {
      if (String(rows[i][0] || '').trim() === circularId) {
        sheet.deleteRow(i + 1);
        appendAuditLog_(admin.userId, admin.role, 'adminDeleteCircular', circularId, 'Deleted circular');
        return { success: true, message: 'Circular deleted.' };
      }
    }
    return { success: false, error: 'Circular not found.' };
  } finally {
    lock.releaseLock();
  }
}

function handleResetMemberPassword_(data) {
  var identifier        = sanitizeText_(data && data.identifier);
  var verificationType  = sanitizeText_(data && data.verificationType) || 'dob';
  var verificationValue = sanitizeText_(data && data.verificationValue);
  var newPassword       = String((data && data.newPassword) || '');

  if (!identifier || !verificationValue) {
    return { success: false, error: 'Member ID / Mobile and verification detail are required.' };
  }
  if (newPassword.length < 6) {
    return { success: false, error: 'New password must be at least 6 characters.' };
  }

  var rateKey = identifier.toUpperCase();
  if (checkRateLimit_('resetPwd', rateKey)) {
    return { success: false, error: 'Too many failed reset attempts. Please wait 15 minutes before trying again.' };
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var peopleRows = ss.getSheetByName(TABS.PEOPLE).getDataRange().getValues();
  var cleanPhone = normalizePhone_(identifier);
  var upperId    = identifier.toUpperCase();
  var matchedPerson = null;

  for (var i = 1; i < peopleRows.length; i++) {
    var rowCode  = String(peopleRows[i][0] || '').trim().toUpperCase();
    var rowPhone = normalizePhone_(peopleRows[i][4]);
    if (rowCode === upperId || (cleanPhone.length === 10 && rowPhone === cleanPhone)) {
      matchedPerson = rowToPerson_(peopleRows[i]);
      break;
    }
  }

  if (!matchedPerson) {
    recordFailedAttempt_('resetPwd', rateKey);
    return { success: false, error: 'Member record not found for that ID or mobile number.' };
  }

  var details   = matchedPerson.details || {};
  var storedDob = sanitizeText_(details.dob);
  var storedV4  = sanitizeText_(details.voterLast4).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(-4);

  if (!storedDob && !storedV4) {
    return {
      success: false,
      error: 'No self-service verification detail is on file for this profile. Please contact an OSD Administrator to reset your password.'
    };
  }

  var verified = false;
  if (verificationType === 'voter4') {
    var inputV4 = verificationValue.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(-4);
    if (storedV4 && inputV4 && constantTimeEqual_(storedV4, inputV4)) {
      verified = true;
    }
  } else {
    if (storedDob && constantTimeEqual_(storedDob, verificationValue)) {
      verified = true;
    }
  }

  if (!verified) {
    recordFailedAttempt_('resetPwd', rateKey);
    return { success: false, error: 'Verification detail does not match our records.' };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var accSheet = ss.getSheetByName(TABS.ACCOUNTS);
    var accRows  = accSheet.getDataRange().getValues();
    var newHash  = hashPasswordSalted_(newPassword);
    var updated  = false;

    for (var j = 1; j < accRows.length; j++) {
      if (String(accRows[j][2] || '').trim().toUpperCase() === matchedPerson.code.toUpperCase()) {
        accSheet.getRange(j + 1, 2).setValue(newHash);
        updated = true;
        break;
      }
    }
    if (!updated) {
      accSheet.appendRow(["'" + matchedPerson.phone, newHash, matchedPerson.code, new Date().toISOString()]);
    }

    invalidateUserSessions_(ss, matchedPerson.code);
    clearRateLimit_('resetPwd', rateKey);
    appendAuditLog_(matchedPerson.code, 'member', 'resetMemberPassword', matchedPerson.code, 'Self-service password reset completed');

    return {
      success: true,
      code: matchedPerson.code,
      message: 'Password reset successfully. Please log in with your new password.'
    };
  } finally {
    lock.releaseLock();
  }
}

function handleAdminResetMemberPassword_(token, data) {
  var admin = requireAdmin_(token);
  if (!admin) return { success: false, error: 'Admin authorization required.' };

  var code = sanitizeText_(data && data.code);
  if (!code) return { success: false, error: 'Member code is required.' };

  var person = findPersonByCode_(code);
  if (!person) return { success: false, error: 'Member not found for code: ' + code };
  if (!canAdminAccessDistrict_(admin, person.district)) {
    return { success: false, error: 'Access denied: Member is outside your assigned district.' };
  }

  var tempPassword = sanitizeText_(data && data.temporaryPassword);
  if (!tempPassword) {
    var chars = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
    tempPassword = '';
    for (var k = 0; k < 6; k++) {
      tempPassword += chars.charAt(Math.floor(Math.random() * chars.length));
    }
  } else if (tempPassword.length < 6) {
    return { success: false, error: 'Temporary password must be at least 6 characters.' };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss       = SpreadsheetApp.getActiveSpreadsheet();
    var accSheet = ss.getSheetByName(TABS.ACCOUNTS);
    var accRows  = accSheet.getDataRange().getValues();
    var newHash  = hashPasswordSalted_(tempPassword);
    var updated  = false;

    for (var i = 1; i < accRows.length; i++) {
      if (String(accRows[i][2] || '').trim().toUpperCase() === person.code.toUpperCase()) {
        accSheet.getRange(i + 1, 2).setValue(newHash);
        updated = true;
        break;
      }
    }
    if (!updated) {
      accSheet.appendRow(["'" + person.phone, newHash, person.code, new Date().toISOString()]);
    }

    invalidateUserSessions_(ss, person.code);
    appendAuditLog_(
      admin.userId,
      admin.role,
      'adminResetMemberPassword',
      person.code,
      'Admin issued temporary password reset'
    );

    return {
      success: true,
      code: person.code,
      temporaryPassword: tempPassword,
      message: 'Temporary password set for ' + person.code + '.'
    };
  } finally {
    lock.releaseLock();
  }
}

// ============================================================================
// 5. SECURITY, SESSION & AUDIT HELPERS
// ============================================================================

function getPasswordSecretSalt_() {
  try {
    var props = PropertiesService.getScriptProperties();
    var secret = props.getProperty('PASSWORD_SECRET_SALT');
    if (!secret) {
      secret = Utilities.getUuid().replace(/-/g, '');
      props.setProperty('PASSWORD_SECRET_SALT', secret);
    }
    return secret;
  } catch (e) {
    return FALLBACK_SECRET_SALT;
  }
}

function hashPasswordSalted_(password) {
  var userSalt   = Utilities.getUuid().replace(/-/g, '');
  var serverSalt = getPasswordSecretSalt_();
  var digest     = sha256Hex_(userSalt + ':' + serverSalt + ':' + password);
  return 'v2:' + userSalt + ':' + digest;
}

function verifyPasswordDetailed_(password, storedValue) {
  var stored = String(storedValue || '').trim();
  if (!stored) return { valid: false, needsUpgrade: false };

  var parts = stored.split(':');

  // 1. Current v2 format: v2:userSalt:digest (with ScriptProperties server salt)
  if (parts.length === 3 && parts[0] === 'v2' && parts[1] && parts[2]) {
    var serverSalt = getPasswordSecretSalt_();
    var actualV2   = sha256Hex_(parts[1] + ':' + serverSalt + ':' + password);
    if (constantTimeEqual_(actualV2, parts[2])) {
      return { valid: true, needsUpgrade: false };
    }
    // Check fallback server salt in case properties were temporarily inaccessible
    var fallbackV2 = sha256Hex_(parts[1] + ':' + FALLBACK_SECRET_SALT + ':' + password);
    if (constantTimeEqual_(fallbackV2, parts[2])) {
      return { valid: true, needsUpgrade: false };
    }
    return { valid: false, needsUpgrade: false };
  }

  // 2. Legacy Salted hash format: salt:hash
  if (parts.length === 2 && parts[0] && parts[1]) {
    var actualHash = sha256Hex_(parts[0] + ':' + password);
    if (constantTimeEqual_(actualHash, parts[1])) {
      return { valid: true, needsUpgrade: true };
    }
  }

  // 3. Direct SHA-256 hex fallback
  var plainHash = sha256Hex_(password);
  if (constantTimeEqual_(plainHash, stored.toLowerCase())) {
    return { valid: true, needsUpgrade: true };
  }

  // 4. Plaintext fallback (if entered directly in Sheet without hashing)
  if (password === stored) {
    return { valid: true, needsUpgrade: true };
  }

  return { valid: false, needsUpgrade: false };
}

function verifyPasswordSalted_(password, storedValue) {
  return verifyPasswordDetailed_(password, storedValue).valid;
}

function checkRateLimit_(scope, identifier) {
  try {
    var cache = CacheService.getScriptCache();
    var key = 'rl_' + scope + '_' + sha256Hex_(String(identifier || '').toLowerCase()).slice(0, 24);
    var count = parseInt(cache.get(key), 10) || 0;
    return count >= MAX_LOGIN_ATTEMPTS;
  } catch (e) {
    return false;
  }
}

function recordFailedAttempt_(scope, identifier) {
  try {
    var cache = CacheService.getScriptCache();
    var key = 'rl_' + scope + '_' + sha256Hex_(String(identifier || '').toLowerCase()).slice(0, 24);
    var count = (parseInt(cache.get(key), 10) || 0) + 1;
    cache.put(key, String(count), RATE_LIMIT_WINDOW_SEC);
  } catch (e) {}
}

function clearRateLimit_(scope, identifier) {
  try {
    var cache = CacheService.getScriptCache();
    var key = 'rl_' + scope + '_' + sha256Hex_(String(identifier || '').toLowerCase()).slice(0, 24);
    cache.remove(key);
  } catch (e) {}
}

function sha256Hex_(input) {
  var raw = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    input,
    Utilities.Charset.UTF_8
  );
  var hex = '';
  for (var i = 0; i < raw.length; i++) {
    var b = raw[i];
    if (b < 0) b += 256;
    var s = b.toString(16);
    if (s.length === 1) s = '0' + s;
    hex += s;
  }
  return hex;
}

function constantTimeEqual_(a, b) {
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function createSession_(userId, role, assignedDistrict) {
  var ss        = SpreadsheetApp.getActiveSpreadsheet();
  var sheet     = ss.getSheetByName(TABS.SESSIONS);
  pruneExpiredSessions_(sheet);
  var token     = Utilities.getUuid() + '-' + Utilities.getUuid().slice(0, 8);
  var now       = new Date();
  var expiresAt = new Date(now.getTime() + SESSION_DURATION_DAYS * 24 * 60 * 60 * 1000);

  sheet.appendRow([
    token,
    userId,
    role,
    assignedDistrict || '',
    expiresAt.toISOString(),
    now.toISOString()
  ]);

  return token;
}

function pruneExpiredSessions_(sheet) {
  try {
    if (!sheet || sheet.getLastRow() <= 1) return;
    var rows = sheet.getDataRange().getValues();
    var nowMs = Date.now();
    var deleted = 0;
    for (var i = rows.length - 1; i >= 1 && deleted < 20; i--) {
      var expMs = new Date(rows[i][4]).getTime();
      if (isNaN(expMs) || nowMs > expMs) {
        sheet.deleteRow(i + 1);
        deleted++;
      }
    }
  } catch (e) {}
}

function invalidateUserSessions_(ss, userId) {
  try {
    var sheet = ss.getSheetByName(TABS.SESSIONS);
    if (!sheet || sheet.getLastRow() <= 1) return;
    var target = String(userId || '').trim().toUpperCase();
    var rows = sheet.getDataRange().getValues();
    for (var i = rows.length - 1; i >= 1; i--) {
      if (String(rows[i][1] || '').trim().toUpperCase() === target) {
        sheet.deleteRow(i + 1);
      }
    }
  } catch (e) {}
}

function validateSession_(token, allowedRoles) {
  if (!token) return null;
  var cleanToken = String(token).trim();
  var ss         = SpreadsheetApp.getActiveSpreadsheet();
  var sheet      = ss.getSheetByName(TABS.SESSIONS);
  var rows       = sheet.getDataRange().getValues();
  var nowMs      = Date.now();

  for (var i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][0]).trim() === cleanToken) {
      var expMs = new Date(rows[i][4]).getTime();
      if (isNaN(expMs) || nowMs > expMs) {
        try { sheet.deleteRow(i + 1); } catch (_) {}
        return null;
      }
      var role = String(rows[i][2]).trim().toLowerCase();
      if (allowedRoles && allowedRoles.indexOf(role) === -1) {
        return null;
      }
      return {
        token: cleanToken,
        userId: String(rows[i][1]).trim(),
        role: role,
        assignedDistrict: String(rows[i][3] || '').trim()
      };
    }
  }
  return null;
}

function requireAdmin_(token) {
  return validateSession_(token, ['super_admin', 'district_admin']);
}

function canAdminAccessDistrict_(admin, district) {
  if (admin.role === 'super_admin') return true;
  if (!admin.assignedDistrict) return false;
  return String(district || '').trim().toLowerCase() === admin.assignedDistrict.toLowerCase();
}

function appendAuditLog_(actorUsername, actorRole, action, targetCode, details) {
  try {
    var ss    = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(TABS.AUDIT_LOG);
    if (!sheet) return;
    sheet.appendRow([
      new Date().toISOString(),
      sanitizeSheetCell_(actorUsername || 'unknown'),
      actorRole || '',
      action || '',
      sanitizeSheetCell_(targetCode || ''),
      sanitizeSheetCell_(details || '')
    ]);
  } catch (e) {
    Logger.log('AuditLog write warning: ' + e);
  }
}

// ============================================================================
// 6. DATA & UTILITY HELPERS
// ============================================================================

function initTab_(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  } else {
    // Non-destructive column header upgrade: append any missing columns at the right end
    var lastCol = Math.max(1, sheet.getLastColumn());
    var existingHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
      return String(h || '').trim();
    });
    var nextCol = lastCol + 1;
    headers.forEach(function (h) {
      if (existingHeaders.indexOf(h) === -1) {
        sheet.getRange(1, nextCol).setValue(h).setFontWeight('bold');
        existingHeaders.push(h);
        nextCol++;
      }
    });
  }
}

function getColumnValuesSet_(sheet, colIndex) {
  var set  = {};
  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    var key = String(data[i][colIndex] || '').trim();
    if (key) set[key] = true;
  }
  return set;
}

function getOrCreateBackupFolder_(folderName) {
  var folders = DriveApp.getFoldersByName(folderName);
  if (folders.hasNext()) {
    return folders.next();
  }
  return DriveApp.createFolder(folderName);
}

function findPersonByCode_(code) {
  var ss     = SpreadsheetApp.getActiveSpreadsheet();
  var rows   = ss.getSheetByName(TABS.PEOPLE).getDataRange().getValues();
  var target = String(code || '').trim();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === target) {
      return rowToPerson_(rows[i]);
    }
  }
  return null;
}

function rowToPerson_(row) {
  var details = safeParseJson_(row[11]);
  var partyMember = sanitizeText_(row[15]) || sanitizeText_(details.politicalPartyMember);
  var partyName   = sanitizeText_(row[16]) || sanitizeText_(details.politicalPartyName);
  return {
    code:                 String(row[0] || '').trim(),
    type:                 String(row[1] || '').trim(),
    status:               String(row[2] || '').trim(),
    name:                 String(row[3] || '').trim(),
    phone:                normalizePhone_(row[4]),
    email:                String(row[5] || '').trim(),
    district:             String(row[6] || '').trim(),
    constituency:         String(row[7] || '').trim(),
    block:                String(row[8] || '').trim(),
    panchayat:            String(row[9] || '').trim(),
    village:              String(row[10] || '').trim(),
    details:              details,
    photo:                (details || {}).photo || '',
    adminNotes:           String(row[12] || '').trim(),
    joinDate:             formatCellIso_(row[13]),
    updatedAt:            formatCellIso_(row[14]),
    politicalPartyMember: partyMember,
    politicalPartyName:   partyName
  };
}

function getRoleTargetsConfig_() {
  var result = {};
  Object.keys(DEFAULT_ROLE_TARGETS).forEach(function (k) {
    var d = DEFAULT_ROLE_TARGETS[k];
    result[k] = {
      membersAdded: d.membersAdded,
      socialWork:   d.socialWork,
      meetings:     d.meetings
    };
  });
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(TABS.SETTINGS);
    if (!sheet) return result;
    var rows = sheet.getDataRange().getValues();
    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][0]).trim() === 'roleTargetsJSON') {
        var parsed = safeParseJson_(rows[i][1]);
        if (parsed && typeof parsed === 'object') {
          Object.keys(parsed).forEach(function (roleCode) {
            if (parsed[roleCode] && typeof parsed[roleCode] === 'object') {
              result[roleCode] = {
                membersAdded: Math.max(0, parseInt(parsed[roleCode].membersAdded, 10) || 0),
                socialWork:   Math.max(0, parseInt(parsed[roleCode].socialWork, 10) || 0),
                meetings:     Math.max(0, parseInt(parsed[roleCode].meetings, 10) || 0)
              };
            }
          });
        }
        break;
      }
    }
  } catch (e) {
    Logger.log('getRoleTargetsConfig_ fallback warning: ' + e);
  }
  return result;
}

function normalizeWorkCategory_(rawCat, activityText) {
  var c = sanitizeText_(rawCat);
  if (VALID_WORK_CATEGORIES.indexOf(c) !== -1) {
    return c;
  }
  var lower = (c + ' ' + sanitizeText_(activityText)).toLowerCase();
  if (lower.indexOf('member') !== -1 || lower.indexOf('onboard') !== -1 || lower.indexOf('recruit') !== -1 || lower.indexOf('outreach') !== -1) {
    return 'membersAdded';
  }
  if (lower.indexOf('meeting') !== -1 || lower.indexOf('assembly') !== -1 || lower.indexOf('town hall') !== -1) {
    return 'meetings';
  }
  return 'socialWork';
}

function getMonthlyWorkProgressMap_(ss, monthPrefix) {
  var map = {};
  var workSheet = ss.getSheetByName(TABS.WORK_LOGS);
  if (!workSheet) return map;
  var rows = workSheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    var code = String(rows[i][1] || '').trim();
    if (!code) continue;
    var dateStr = formatCellDate_(rows[i][3]);
    var loggedIso = formatCellIso_(rows[i][9]);
    var logMonth = (dateStr && dateStr.length >= 7) ? dateStr.slice(0, 7) : (loggedIso ? loggedIso.slice(0, 7) : '');
    if (logMonth !== monthPrefix) continue;

    if (!map[code]) {
      map[code] = { membersAdded: 0, socialWork: 0, meetings: 0, totalLogs: 0 };
    }
    var cat = normalizeWorkCategory_(rows[i][10], rows[i][5]);
    var cnt = Math.max(1, parseInt(rows[i][11], 10) || 1);
    map[code][cat] = (map[code][cat] || 0) + cnt;
    map[code].totalLogs++;
  }
  return map;
}

function safeParseJson_(str) {
  try {
    return str ? JSON.parse(String(str)) : {};
  } catch (e) {
    return {};
  }
}

function normalizePhone_(val) {
  return String(val || '').replace(/\D/g, '').slice(-10);
}

function sanitizeText_(val) {
  return String(val === undefined || val === null ? '' : val).trim();
}

function sanitizeSheetCell_(val) {
  var s = String(val === undefined || val === null ? '' : val).trim();
  if (/^[=+\-@\t\r]/.test(s)) {
    return "'" + s;
  }
  return s;
}

function getAppConfigSettings_(ss) {
  var cfg = { latestApkVersionCode: 1, apkDownloadUrl: '' };
  try {
    var sheet = ss.getSheetByName(TABS.SETTINGS);
    if (!sheet) return cfg;
    var rows = sheet.getDataRange().getValues();
    for (var i = 1; i < rows.length; i++) {
      var k = String(rows[i][0] || '').trim();
      if (k === 'latestApkVersionCode') {
        cfg.latestApkVersionCode = parseInt(rows[i][1], 10) || 1;
      } else if (k === 'apkDownloadUrl') {
        cfg.apkDownloadUrl = String(rows[i][1] || '').trim();
      }
    }
  } catch (e) {}
  return cfg;
}

function formatCellIso_(val) {
  if (!val) return '';
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function formatCellDate_(val) {
  if (!val) return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return String(val);
}

function csvEscape_(val) {
  var s = String(val === undefined || val === null ? '' : val);
  if (/^[=+\-@\t\r]/.test(s)) {
    s = "'" + s;
  }
  return '"' + s.replace(/"/g, '""') + '"';
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Pads sequence numbers to at least 5 digits (00001..99999) and expands
 * cleanly to 6+ digits (100000+) without truncation once 99,999 is exceeded.
 */
function formatSequenceNumber_(seq) {
  var s = String(Math.max(1, parseInt(seq, 10) || 1));
  if (typeof s.padStart === 'function') {
    return s.padStart(5, '0');
  }
  while (s.length < 5) s = '0' + s;
  return s;
}

/**
 * Atomically reserves #00001 (enforces minimum floor = 1) and increments the
 * sequence counter for any role prefix so registrations start at -00002.
 */
function nextMemberCode_(countersSheet, roleType) {
  var cData = countersSheet.getDataRange().getValues();
  var currentVal = 1;
  var counterRow = -1;
  for (var j = 1; j < cData.length; j++) {
    if (String(cData[j][0]).trim() === roleType) {
      counterRow = j + 1;
      currentVal = Math.max(1, parseInt(cData[j][1], 10) || 0);
      break;
    }
  }
  var nextCount = currentVal + 1; // Always >= 2 (-00002+)
  if (counterRow > 0) {
    countersSheet.getRange(counterRow, 2).setValue(nextCount);
  } else {
    countersSheet.appendRow([roleType, nextCount]);
  }
  return roleType + '-' + formatSequenceNumber_(nextCount);
}

function clearSheetDataRows_(sheet) {
  if (!sheet) return;
  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    sheet.deleteRows(2, lastRow - 1);
  }
}

// ============================================================================
// 6. PRE-LAUNCH PRODUCTION RESET HELPER (Apps Script Toolbar Only)
// ============================================================================

/**
 * Safely resets test data before production launch while reserving #00001
 * across ALL role prefixes and creating the pre-approved Founding President invite.
 *
 * IMPORTANT: Run manually from the Apps Script editor toolbar ONLY.
 * This is NEVER exposed via doGet() or doPost().
 */
function resetForProductionLaunch() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  // 1. Ensure all tabs, headers & column formats exist
  setupSheets();

  // 2. Clear all data rows below Row 1 headers in test/operational tabs
  //    (Preserves Row 1 headers, AdminUsers, Settings, and News)
  var tabsToClear = [
    TABS.PEOPLE,
    TABS.ACCOUNTS,
    TABS.WORK_LOGS,
    TABS.INVITES,
    TABS.AUDIT_LOG,
    TABS.SESSIONS
  ];
  tabsToClear.forEach(function (tabName) {
    clearSheetDataRows_(ss.getSheetByName(tabName));
  });

  // 3. Reset every role counter in Counters tab to 1 (#00001 permanently reserved;
  //    next public/invited registration in every role gets -00002)
  var countersSheet = ss.getSheetByName(TABS.COUNTERS);
  clearSheetDataRows_(countersSheet);
  ALL_ROLES.forEach(function (roleCode) {
    countersSheet.appendRow([roleCode, 1]);
  });

  // 4. Create one clean, pre-approved Founding President invite (FC-00001 -> OSD-FC-00001)
  var now = new Date().toISOString();
  var invitesSheet = getOrInitInvitesSheet_(ss);
  invitesSheet.appendRow([
    'FC-00001',
    'OSD-FC',
    '',
    '',
    'Active',
    now,
    '',
    ''
  ]);

  // 5. Log clean audit entry
  appendAuditLog_(
    'SYSTEM',
    'super_admin',
    'resetForProductionLaunch',
    'OSD-FC-00001',
    'Cleared test data (People, Accounts, WorkLogs, Invites, AuditLog, Sessions). ' +
    'Reset all role counters to 1 (#00001 reserved). Seeded Founding President invite FC-00001.'
  );

  Logger.log('====================================================================');
  Logger.log('OSD CONNECT: PRODUCTION LAUNCH RESET COMPLETE');
  Logger.log('1) Cleared test rows in: People, Accounts, WorkLogs, Invites, AuditLog, Sessions');
  Logger.log('2) Preserved: Row 1 headers, AdminUsers, Settings, News');
  Logger.log('3) Reset all role counters to 1 (#00001 reserved; next registrations start at -00002)');
  Logger.log('4) Founding President Invite Code: FC-00001 (Founding Circle OSD-FC)');
  Logger.log('   -> Open OSD Connect -> Join -> "Have an Invitation Code?" -> Enter FC-00001');
  Logger.log('   -> Registers single pre-approved profile as OSD-FC-00001');
  Logger.log('      (Counts as 1 Total Member and 1 toward 115 ECI eligibility if No Other Party)');
  Logger.log('====================================================================');
}

// ============================================================================
// 7. REUSABLE ADMIN CREDENTIAL MANAGEMENT HELPER
// ============================================================================

/**
 * Helper function to set or update Admin Login ID and Password in your Google Sheet.
 * 
 * Instructions:
 * 1. Replace the placeholder values for NEW_ADMIN_ID and NEW_ADMIN_PASSWORD below.
 * 2. In Google Apps Script editor, select 'updateAdminCredentials' from the function dropdown.
 * 3. Click 'Run' (and grant authorization if prompted). Check 'Execution log' for confirmation.
 */
function updateAdminCredentials() {
  const NEW_ADMIN_ID = "REPLACE_WITH_ADMIN_ID";
  const NEW_ADMIN_PASSWORD = "REPLACE_WITH_NEW_PASSWORD";
  const ADMIN_NAME = "Admin";

  // Safety checks: ensure placeholder values have been replaced
  if (!NEW_ADMIN_ID || NEW_ADMIN_ID === "REPLACE_WITH_ADMIN_ID" || NEW_ADMIN_ID.trim().length === 0) {
    throw new Error('Please replace "REPLACE_WITH_ADMIN_ID" with your desired Admin Login ID / Username.');
  }
  if (!NEW_ADMIN_PASSWORD || NEW_ADMIN_PASSWORD === "REPLACE_WITH_NEW_PASSWORD" || NEW_ADMIN_PASSWORD.length < 6) {
    throw new Error('Please replace "REPLACE_WITH_NEW_PASSWORD" with a secure password (minimum 6 characters).');
  }

  var cleanAdminId = NEW_ADMIN_ID.trim();
  var cleanPassword = String(NEW_ADMIN_PASSWORD);

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var adminSheet = ss.getSheetByName(TABS.ADMIN_USERS);
  if (!adminSheet) {
    setupSheets();
    adminSheet = ss.getSheetByName(TABS.ADMIN_USERS);
  }

  // Compute exact salted SHA-256 hash using the existing backend security logic
  var passwordHash = hashPasswordSalted_(cleanPassword);
  var data = adminSheet.getDataRange().getValues();
  var adminRowIndex = -1;

  // Search for an existing admin row (match by new ID or update first super_admin row)
  for (var i = 1; i < data.length; i++) {
    var existingUser = String(data[i][0] || '').trim();
    if (existingUser.toLowerCase() === cleanAdminId.toLowerCase()) {
      adminRowIndex = i + 1; // 1-indexed row in Google Sheets
      break;
    }
  }

  // If exact match not found, but an admin row exists, update the first admin row
  if (adminRowIndex === -1 && data.length > 1) {
    adminRowIndex = 2; // Update first admin row (row 2)
  }

  if (adminRowIndex > 0) {
    // Update existing row: Column 1 = username, Column 2 = passwordHash, Column 3 = role, Column 4 = assignedDistrict
    adminSheet.getRange(adminRowIndex, 1).setValue(cleanAdminId);
    adminSheet.getRange(adminRowIndex, 2).setValue(passwordHash);
    adminSheet.getRange(adminRowIndex, 3).setValue('super_admin');
    adminSheet.getRange(adminRowIndex, 4).setValue(''); // empty = all districts
    Logger.log('SUCCESS: Updated existing Admin user at row ' + adminRowIndex + ' in sheet "' + TABS.ADMIN_USERS + '".');
  } else {
    // Append new admin row
    adminSheet.appendRow([
      cleanAdminId,
      passwordHash,
      'super_admin',
      '' // empty = all districts
    ]);
    Logger.log('SUCCESS: Appended new Admin user in sheet "' + TABS.ADMIN_USERS + '".');
  }

  // Record action in AuditLog
  try {
    appendAuditLog_(
      cleanAdminId,
      'super_admin',
      'updateAdminCredentials',
      cleanAdminId,
      'Admin credentials set/updated via Apps Script helper function (' + ADMIN_NAME + ')'
    );
  } catch (auditErr) {
    Logger.log('Audit log notice: ' + auditErr.message);
  }

  Logger.log('====================================================');
  Logger.log('ADMIN CREDENTIALS CONFIGURED SUCCESSFULLY');
  Logger.log('Admin ID / Username : ' + cleanAdminId);
  Logger.log('Password Hash       : ' + passwordHash.slice(0, 16) + '... (Salted SHA-256)');
  Logger.log('Role                : super_admin (Full Access)');
  Logger.log('Sheet Tab           : ' + TABS.ADMIN_USERS);
  Logger.log('====================================================');
}

