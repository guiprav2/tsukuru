// Where the license service (api/) is, and the public half of its signing key, which "node api/bin/licenses.mjs setup" writes here. Neither is a secret.
// While either is missing, licenses aren't checked, and any text works as a key.
export let API = ''; // such as 'https://tsukuru-licenses.netlify.app'
export let PUBLIC_KEY = null;
