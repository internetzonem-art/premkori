import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

const recommended = firebaseRulesPlugin.configs['flat/recommended'];
export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'server.js'],
  },
  ...(Array.isArray(recommended) ? recommended : [recommended]),
];
