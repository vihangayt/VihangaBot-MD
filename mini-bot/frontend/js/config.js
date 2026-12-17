/*
 * Vihanga MD frontend config.
 * Add every Heroku backend here. `id` must equal that app's SERVER_ID env var.
 */
window.VMD_CONFIG = {
  botName: 'VIHANGA MD',
  servers: [
    { id: 'vmd-1', url: 'https://vihanga-md-1.herokuapp.com' },
    { id: 'vmd-2', url: 'https://vihanga-md-2.herokuapp.com' },
    // { id: 'vmd-3', url: 'https://vihanga-md-3.herokuapp.com' },
    // ... up to vmd-10
  ],
  ownerNumber: '94762898541',
  channelLink: '',
  groupLink: '',
};
