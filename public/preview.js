// Operator preview, opened by staff from the admin sidebar (?preview=operator).
// It runs in its own tab on demo data only: the flow addresses are blanked so nothing
// reaches SharePoint or email, and this tab keeps everything in sessionStorage, so it
// can't touch the real sign-in or data cache in the staff member's other tabs.
//
// Presentation demo (?demo=1): the same isolation, signed in as the demo project lead
// (Lotus-admin) so the link opens straight to the admin view. It stays on for this tab
// (?demo=0 turns it off).
(function () {
  var q = new URLSearchParams(location.search);
  var demo = false;
  try {
    if (q.get('demo') === '1') sessionStorage.setItem('lotus-demo-link', '1');
    if (q.get('demo') === '0') sessionStorage.removeItem('lotus-demo-link');
    demo = sessionStorage.getItem('lotus-demo-link') === '1';
  } catch (e) { demo = q.get('demo') === '1'; }
  var preview = q.get('preview') === 'operator';
  if (!preview && !demo) return;
  try { Object.defineProperty(window, 'localStorage', { value: window.sessionStorage, configurable: true }); } catch (e) { /* keep going: no flow URLs below */ }
  var c = (window.ONSITE_CONFIG = window.ONSITE_CONFIG || {});
  c.readUrl = ''; c.writeUrl = ''; c.authUrl = '';
  if (preview) c.preview = true;
  else { c.correctionsUrl = ''; c.syncUrl = ''; c.deleteUserUrl = ''; c.demoLink = true; }
})();
