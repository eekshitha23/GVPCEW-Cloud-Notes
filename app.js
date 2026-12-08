// GVPCEW Cloud Notes — corrected PDF, PPT, PPTX version.
// Paste the SAME Project URL and publishable key from your CURRENT app.js
// into these first two values. Never use your secret/service_role key.
const SUPABASE_URL = "https://hencdiktzdrmnrlvswja.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_34lC1DQ4qVp0oKO5gLRnPg_9np7etkn';

const isConfigured = /^https:\/\/[^\s/]+\.supabase\.co\/?$/.test(SUPABASE_URL) &&
  !SUPABASE_PUBLISHABLE_KEY.includes('PASTE_') &&
  SUPABASE_PUBLISHABLE_KEY.length > 20;
const cloud = isConfigured && window.supabase
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)
  : null;
const bucket = 'college-notes';
const MIME_TYPES = {
  pdf: 'application/pdf',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
};
const MAX_SIZE = 10 * 1024 * 1024;
let allFiles = [];
let isUploading = false;
let ownedNames = new Set();
let isSignedIn = false;
const DEPARTMENTS = new Set(['CSE', 'ECE', 'EEE', 'IT', 'CSM']);
const el = (id) => document.getElementById(id);

function showMessage(message, error = false) {
  el('message').textContent = message;
  el('message').className = 'message' + (error ? ' error' : '');
}
function withTimeout(promise, milliseconds, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), milliseconds);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
function credentials() {
  return { email: el('email').value.trim(), password: el('password').value };
}
function checkCredentials() {
  const { email, password } = credentials();
  if (!email.includes('@') || password.length < 6) {
    showMessage('Enter a valid email and a password of at least 6 characters.', true);
    return false;
  }
  return true;
}

async function signUp() {
  if (!checkCredentials() || !cloud) return;
  showMessage('Creating your account...');
  try {
    const { email, password } = credentials();
    const { data, error } = await withTimeout(
      cloud.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin } }),
      20000, 'Signup timed out. Check your connection.'
    );
    if (error) throw error;
    showMessage(data.session
      ? 'Account created! You are logged in.'
      : 'Account created. Confirm the email using the same laptop, then log in.');
    await updateAccount();
  } catch (error) {
    console.error('Signup error:', error);
    showMessage('Signup failed: ' + error.message, true);
  }
}
async function logIn() {
  if (!checkCredentials() || !cloud) return;
  showMessage('Logging in...');
  try {
    const { email, password } = credentials();
    const { error } = await withTimeout(cloud.auth.signInWithPassword({ email, password }),
      20000, 'Login timed out. Check your connection.');
    if (error) throw error;
    showMessage('Login successful. You can upload PDFs and PPTs.');
    await updateAccount();
  } catch (error) {
    console.error('Login error:', error);
    showMessage('Login failed: ' + error.message, true);
  }
}
async function logOut() {
  if (!cloud) return;
  try {
    const { error } = await cloud.auth.signOut();
    if (error) throw error;
    await updateAccount();
    showMessage('Logged out successfully.');
  } catch (error) { showMessage('Logout failed: ' + error.message, true); }
}
async function updateAccount() {
  if (!cloud) return;
  try {
    const { data, error } = await withTimeout(cloud.auth.getUser(), 15000, 'Login check timed out.');
    if (error && error.name !== 'AuthSessionMissingError') console.warn('Session:', error.message);
    const user = data?.user;
    const signedIn = Boolean(user);
    const wasSignedIn = isSignedIn;
    isSignedIn = signedIn;
    document.body.classList.toggle('logged-in', signedIn);
    document.body.classList.toggle('logged-out', !signedIn);
    el('userStatus').textContent = signedIn ? user.email : 'Guest mode';
    el('loginArea').classList.toggle('hidden', signedIn);
    el('loggedInArea').classList.toggle('hidden', !signedIn);
    el('logoutBtn').classList.toggle('hidden', !signedIn);
    el('uploadBtn').disabled = !signedIn || isUploading;
    el('uploadHint').textContent = signedIn
      ? 'Choose a department, type a subject, then choose PDF / PPT / PPTX.'
      : 'Log in first to enable uploading.';
    if (signedIn) {
      // Fetch cloud notes only AFTER login succeeds.
      if (!wasSignedIn) await loadNotes();
      await loadOwnedNames();
      renderNotes();
    } else {
      if (!el('pptxPreview').classList.contains('hidden')) closePptxPreview();
      ownedNames.clear();
      allFiles = [];
      el('notesList').replaceChildren();
    }
  } catch (error) {
    console.error('Account status error:', error);
    showMessage('Cannot check login: ' + error.message, true);
  }
}
function decodeTitle(storedName) {
  const parts = storedName.split('__');
  // New files: CSE__Subject__timestamp__file.pdf
  if (parts.length >= 4 && DEPARTMENTS.has(parts[0])) return {
    department: parts[0],
    subject: parts[1].replaceAll('_', ' '),
    title: parts.slice(3).join('__').replaceAll('_', ' ')
  };
  // Existing uploads remain visible: Subject__timestamp__file.pdf
  if (parts.length >= 3) return {
    department: 'Not set',
    subject: parts[0].replaceAll('_', ' '),
    title: parts.slice(2).join('__').replaceAll('_', ' ')
  };
  return { department: 'Not set', subject: 'General', title: storedName.replaceAll('_', ' ') };
}

// Supabase RPC returns ONLY the object names owned by the currently logged-in user.
// The database DELETE policy enforces ownership independently of this button.
async function loadOwnedNames() {
  if (!cloud || !isSignedIn) { ownedNames.clear(); return; }
  try {
    const { data, error } = await withTimeout(
      cloud.rpc('gvpcew_my_note_paths'), 15000,
      'Could not check which notes belong to you.'
    );
    if (error) throw error;
    ownedNames = new Set((data || []).map(row => row.object_name));
  } catch (error) {
    ownedNames.clear();
    console.warn('Delete permission setup required:', error);
    // Delete is optional. Upload and download still work without the delete RPC.
  }
}

async function deleteNote(objectName) {
  if (!cloud || !isSignedIn || !ownedNames.has(objectName)) return;
  const { title } = decodeTitle(objectName);
  if (!window.confirm(`Permanently delete "${title}" from cloud storage? This cannot be undone.`)) return;
  showMessage('Deleting note...');
  try {
    const { error } = await withTimeout(
      cloud.storage.from(bucket).remove([objectName]), 20000,
      'Delete request timed out. Refresh and check before trying again.'
    );
    if (error) throw error;
    ownedNames.delete(objectName);
    allFiles = allFiles.filter(file => file.name !== objectName);
    renderNotes();
    showMessage('Note deleted successfully.');
  } catch (error) {
    console.error('Delete error:', error);
    showMessage('Delete failed: ' + (error?.message || String(error)) + '. You can only delete notes you own.', true);
  }
}

// Private storage access: every click requires the logged-in Supabase JWT.
// The bucket MUST also be Private, with authenticated-only SELECT policy.
const previewUrls = [];
async function openPrivateNote(objectName, action, button) {
  if (!cloud || !isSignedIn) return showMessage('Please log in first.', true);
  let previewTab = null;
  if (action === 'view') {
    // Open tab immediately on user click so popup blockers allow it.
    previewTab = window.open('', '_blank');
    if (previewTab) {
      previewTab.opener = null;
      previewTab.document.title = 'Loading PDF...';
      previewTab.document.body.textContent = 'Loading PDF...';
    }
  }
  const oldText = button.textContent;
  button.disabled = true;
  button.textContent = 'Please wait...';
  try {
    const { data: authData, error: authError } = await cloud.auth.getUser();
    if (authError || !authData?.user) throw new Error('Login expired. Please sign in again.');
    const { data, error } = await withTimeout(
      cloud.storage.from(bucket).download(objectName), 30000,
      'File download timed out. Please try again.'
    );
    if (error) throw error;
    const objectUrl = URL.createObjectURL(data);
    const filename = decodeTitle(objectName).title;
    if (action === 'view') {
      previewUrls.push(objectUrl);
      if (previewTab && !previewTab.closed) {
        previewTab.location.replace(objectUrl);
      } else {
        showMessage('Browser blocked preview. Allow pop-ups or use Download.', true);
      }
    } else {
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = filename;
      a.style.display = 'none';
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
      showMessage(filename + ' downloaded.');
    }
  } catch (error) {
    if (previewTab && !previewTab.closed) previewTab.close();
    showMessage('Unable to access note: ' + error.message, true);
  } finally {
    button.disabled = false;
    button.textContent = oldText;
  }
}
window.addEventListener('pagehide', () => previewUrls.forEach(url => URL.revokeObjectURL(url)));

// Preview .pptx in the logged-in browser without publishing the private file.
let pptxViewer = null;
let pptxSlideCount = 0;
let pptxCurrent = 0;
let pptxBusy = false;
let previewRequestId = 0;

function closePptxPreview() {
  previewRequestId++;
  el('pptxPreview').classList.add('hidden');
  document.body.style.overflow = '';
  pptxViewer = null;
  pptxSlideCount = 0;
  pptxCurrent = 0;
  el('pptxPrev').disabled = true;
  el('pptxNext').disabled = true;
  el('pptxCounter').textContent = 'Slide —';
  const canvas = el('pptxCanvas');
  canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
}

function updatePptxControls() {
  el('pptxCounter').textContent = pptxSlideCount ? `Slide ${pptxCurrent + 1} / ${pptxSlideCount}` : 'Slide —';
  el('pptxPrev').disabled = pptxBusy || pptxCurrent <= 0;
  el('pptxNext').disabled = pptxBusy || pptxCurrent >= pptxSlideCount - 1;
}

async function changePptxSlide(direction) {
  if (pptxBusy || !pptxViewer) return;
  if (direction < 0 && pptxCurrent <= 0) return;
  if (direction > 0 && pptxCurrent >= pptxSlideCount - 1) return;
  pptxBusy = true;
  updatePptxControls();
  try {
    if (direction > 0) await pptxViewer.nextSlide();
    else await pptxViewer.previousSlide();
    pptxCurrent += direction;
  } catch (error) {
    showMessage('Slide preview issue: ' + error.message, true);
  } finally {
    pptxBusy = false;
    updatePptxControls();
  }
}

async function viewPptx(objectName, button) {
  if (!cloud || !isSignedIn) return showMessage('Please log in first.', true);
  if (!/\.pptx$/i.test(objectName)) return showMessage('Old .ppt files must first be saved as .pptx for browser preview.', true);
  const requestId = ++previewRequestId;
  const oldText = button.textContent;
  button.disabled = true;
  button.textContent = 'Opening...';
  el('pptxPreview').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  el('pptxStatus').textContent = 'Loading PowerPoint from your private cloud storage...';
  el('pptxTitle').textContent = decodeTitle(objectName).title;
  pptxBusy = true;
  pptxSlideCount = 0;
  pptxCurrent = 0;
  updatePptxControls();
  try {
    if (!window.PptxViewJS?.PPTXViewer || !window.JSZip)
      throw new Error('PPTX viewer library could not load. Check internet, refresh and retry.');
    const { data: authData, error: authError } = await cloud.auth.getUser();
    if (authError || !authData?.user) throw new Error('Login expired. Please sign in again.');
    const { data, error } = await withTimeout(
      cloud.storage.from(bucket).download(objectName), 30000,
      'PowerPoint download timed out. Please try again.'
    );
    if (error) throw error;
    if (requestId !== previewRequestId) return;
    const file = new File([data], decodeTitle(objectName).title, { type: MIME_TYPES.pptx });
    const viewer = new window.PptxViewJS.PPTXViewer({canvas:el('pptxCanvas')});
    await viewer.loadFile(file);
    if (requestId !== previewRequestId) return;
    await viewer.render();
    if (requestId !== previewRequestId) return;
    pptxViewer = viewer;
    pptxSlideCount = viewer.getSlideCount();
    pptxCurrent = 0;
    el('pptxStatus').textContent = 'Use Previous / Next to see the slides.';
  } catch (error) {
    console.error('PPTX preview error:', error);
    if (requestId === previewRequestId) {
      el('pptxStatus').textContent = 'Unable to preview: ' + error.message;
      showMessage('PPTX preview unavailable. The Download button still works.', true);
    }
  } finally {
    button.disabled = false;
    button.textContent = oldText;
    if (requestId === previewRequestId) {
      pptxBusy = false;
      updatePptxControls();
    }
  }
}

function renderNotes() {
  if (!isSignedIn) return;
  const parent = el('notesList');
  parent.replaceChildren();
  const query = el('searchBox').value.trim().toLowerCase();
  const selectedDepartment = el('departmentFilter').value;
  const shown = allFiles.filter((file) => {
    const { department, subject, title } = decodeTitle(file.name);
    return (selectedDepartment === 'all' || department === selectedDepartment) &&
      (department + ' ' + subject + ' ' + title).toLowerCase().includes(query);
  });
  if (!shown.length) {
    const p = document.createElement('p');
    p.className = 'empty';
    p.textContent = allFiles.length
      ? 'No notes match your department or search.'
      : 'No notes yet. Log in and upload the first PDF or PPT!';
    parent.append(p);
    return;
  }
  for (const file of shown) {
    const { department, subject, title } = decodeTitle(file.name);
    const row = document.createElement('div');
    row.className = 'note';
    const detail = document.createElement('div');
    const heading = document.createElement('div');
    heading.className = 'note-title';
    heading.textContent = (file.name.toLowerCase().endsWith('.pdf') ? '📄 ' : '📊 ') + title;
    const sub = document.createElement('div');
    sub.className = 'note-meta';
    sub.textContent = department + ' • ' + subject;
    detail.append(heading, sub);
    const actions = document.createElement('div');
    actions.className = 'note-actions';
    const isPdf = file.name.toLowerCase().endsWith('.pdf');
    if (isPdf) {
      const view = document.createElement('button');
      view.type = 'button';
      view.textContent = 'View PDF';
      view.addEventListener('click', () => openPrivateNote(file.name, 'view', view));
      actions.append(view);
    } else if (file.name.toLowerCase().endsWith('.pptx')) {
      const view = document.createElement('button');
      view.type = 'button';
      view.textContent = 'View PPTX';
      view.addEventListener('click', () => viewPptx(file.name, view));
      actions.append(view);
    }
    const download = document.createElement('button');
    download.type = 'button';
    download.className = 'secondary';
    download.textContent = 'Download';
    download.addEventListener('click', () => openPrivateNote(file.name, 'download', download));
    actions.append(download);
    if (isSignedIn && ownedNames.has(file.name)) {
      const remove = document.createElement('button');
      remove.className = 'delete-note';
      remove.type = 'button';
      remove.textContent = 'Delete';
      remove.setAttribute('aria-label', 'Delete ' + title);
      remove.addEventListener('click', () => deleteNote(file.name));
      actions.append(remove);
    }
    row.append(detail, actions);
    parent.append(row);
  }
}
async function loadNotes() {
  if (!cloud || !isSignedIn) return;
  el('notesList').textContent = 'Loading notes...';
  try {
    const { data, error } = await withTimeout(
      cloud.storage.from(bucket).list('', { limit: 100, sortBy: { column: 'created_at', order: 'desc' } }),
      20000, 'Notes loading timed out. Check internet.'
    );
    if (error) throw error;
    if (!isSignedIn) return; // Logout while request was pending.
    allFiles = (data || []).filter(item => /\.(pdf|ppt|pptx)$/i.test(item.name));
    renderNotes();
  } catch (error) {
    el('notesList').textContent = 'Notes could not be loaded.';
    console.error('List error:', error);
    showMessage('Cannot load notes: ' + error.message, true);
  }
}

async function uploadPdf() {
  if (!cloud || !isSignedIn || isUploading) return showMessage('Please log in first.', true);
  const file = el('pdfFile').files[0];
  if (!file) return showMessage('Select a PDF, PPT or PPTX file.', true);
  const extension = file.name.split('.').pop().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(MIME_TYPES, extension))
    return showMessage('Only PDF, PPT and PPTX files are allowed.', true);
  if (file.size > MAX_SIZE)
    return showMessage('File is too large. Choose a file under 10 MB.', true);

  const button = el('uploadBtn');
  const originalButtonText = button.textContent;
  try {
    isUploading = true;
    button.disabled = true;
    button.textContent = 'Uploading...';
    showMessage('Checking login...');
    const { data, error: authError } = await withTimeout(cloud.auth.getUser(), 15000,
      'Login check timed out. Please log in again.');
    if (authError || !data?.user) throw new Error('Please log in again before uploading.');

    const department = el('department').value;
    if (!DEPARTMENTS.has(department)) throw new Error('Please select a department.');
    const subjectText = el('subject').value.trim();
    if (!subjectText) throw new Error('Please type the subject name.');
    const subject = subjectText.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 60);
    if (!subject) throw new Error('Type a subject using English letters and numbers.');
    const safeFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/__+/g, '_');
    const objectName = department + '__' + subject + '__' + Date.now() + '__' + safeFileName;
    showMessage('Uploading to the cloud...');
    const { error } = await withTimeout(
      cloud.storage.from(bucket).upload(objectName, file, {
        contentType: MIME_TYPES[extension],
        upsert: false
      }),
      30000,
      'Upload timed out after 30 seconds. Check Supabase Storage before trying again.'
    );
    if (error) throw error;
    el('pdfFile').value = '';
    showMessage(file.name + ' uploaded successfully!');
    await loadOwnedNames();
    await loadNotes();
    // Keep the positive confirmation if listing also succeeded.
    if (el('notesList').textContent !== 'Notes could not be loaded.')
      showMessage(file.name + ' uploaded successfully!');
  } catch (error) {
    console.error('Upload error:', error);
    showMessage('Upload failed: ' + (error?.message || String(error)), true);
  } finally {
    isUploading = false;
    button.disabled = !isSignedIn;
    button.textContent = originalButtonText;
  }
}

el('signupBtn').addEventListener('click', signUp);
el('loginBtn').addEventListener('click', logIn);
el('logoutBtn').addEventListener('click', logOut);
el('uploadBtn').addEventListener('click', uploadPdf);
el('refreshBtn').addEventListener('click', loadNotes);
el('searchBox').addEventListener('input', renderNotes);
el('departmentFilter').addEventListener('change', renderNotes);
el('pptxClose').addEventListener('click', closePptxPreview);
el('pptxPrev').addEventListener('click', () => changePptxSlide(-1));
el('pptxNext').addEventListener('click', () => changePptxSlide(1));
el('pptxPreview').addEventListener('click', e => { if (e.target === el('pptxPreview')) closePptxPreview(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !el('pptxPreview').classList.contains('hidden')) closePptxPreview(); });

if (!cloud) {
  el('setupNotice').classList.remove('hidden');
  showMessage('Setup incomplete: paste your Project URL and publishable key in app.js.', true);
} else {
  cloud.auth.onAuthStateChange(() => { setTimeout(() => { updateAccount(); }, 0); });
  updateAccount();
}
