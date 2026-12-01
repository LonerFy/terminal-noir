import { act1 } from './act1.js';
import { act2 } from './act2.js';
import { act3 } from './act3.js';
import { act4 } from './act4.js';
import { act5 } from './act5.js';
export { LESSONS } from './lessons.js';
export { sandbox } from './sandbox.js';

export const MISSIONS = [...act1, ...act2, ...act3, ...act4, ...act5];

export const ACTS = [
  { n: 1, title: 'L’Éveil', theme: 'OSINT & investigation', missions: act1 },
  { n: 2, title: 'Les Seuils', theme: 'Reconnaissance & intrusion', missions: act2 },
  { n: 3, title: 'Le Reliquaire', theme: 'Injections', missions: act3 },
  { n: 4, title: 'La Contagion', theme: 'Réponse à incident', missions: act4 },
  { n: 5, title: 'L’Assaut', theme: 'Attaque en temps réel', missions: act5 },
];

export const missionById = (id) => MISSIONS.find((m) => m.id === id);
export const missionIndex = (id) => MISSIONS.findIndex((m) => m.id === id);
