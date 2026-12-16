// The device ID IS the account. Generated once, stored forever in localStorage.
// No username, no password — the device is the identity.
function getDeviceId() {
  let id = localStorage.getItem('abj_device_id');
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem('abj_device_id', id);
  }
  return id;
}
