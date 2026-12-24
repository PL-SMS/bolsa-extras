// Configuración pública del proyecto de Firebase. No es una contraseña:
// el acceso lo protegen las reglas de la base de datos (reglas.json).
export const firebaseConfig = {
  apiKey: "AIzaSyCeFsI-FxFv-bLUvLDnyxgCsh751SjDfq4",
  authDomain: "bolsa-extras-bbec4.firebaseapp.com",
  databaseURL: "https://bolsa-extras-bbec4-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "bolsa-extras-bbec4",
  storageBucket: "bolsa-extras-bbec4.firebasestorage.app",
  messagingSenderId: "67404708069",
  appId: "1:67404708069:web:135662822d0e12dba8bc0c"
};

// Servicio de avisos (Cloudflare). La clave pública la entrega el propio servicio.
export const avisosURL = "https://avisos-bolsa.bolsa-policia-sms.workers.dev";
