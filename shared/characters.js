// Contestant designs. Every player is auto-assigned one of these on join (no
// avatar editor). They share one rig; silhouette, outfit, hair and accessory
// make each recognizable at a glance.

export const DESIGNS = [
  { id: 'coral', outfit: '#FF6B57', trim: '#FFE7C7', skin: '#F2C4A0', hair: 'swoop', hairColor: '#2A1A14', acc: 'none', build: 'bean', shoe: '#2B2357' },
  { id: 'lime', outfit: '#9BE15D', trim: '#1E4D2B', skin: '#8D5A3B', hair: 'puff', hairColor: '#16110F', acc: 'headphones', build: 'round', shoe: '#FFF4E0' },
  { id: 'sky', outfit: '#47B5FF', trim: '#0E2C6B', skin: '#FFD9B8', hair: 'cap', hairColor: '#C74A2A', acc: 'none', build: 'tall', shoe: '#FF6B57' },
  { id: 'grape', outfit: '#A66BFF', trim: '#FFE3F1', skin: '#C88A62', hair: 'bun', hairColor: '#3B2216', acc: 'glasses', build: 'bean', shoe: '#2B2357' },
  { id: 'mint', outfit: '#3DDBB0', trim: '#0B3B33', skin: '#5E3A26', hair: 'spikes', hairColor: '#0F0B0A', acc: 'none', build: 'tall', shoe: '#FFC94A' },
  { id: 'peach', outfit: '#FFA26B', trim: '#5B2A12', skin: '#F7D2B6', hair: 'bob', hairColor: '#E2B04A', acc: 'bow', build: 'round', shoe: '#5B2A12' },
  { id: 'rose', outfit: '#FF7EB6', trim: '#4A0E2E', skin: '#A86B4A', hair: 'beanie', hairColor: '#21304F', acc: 'none', build: 'bean', shoe: '#FFF4E0' },
  { id: 'teal', outfit: '#2FA6B8', trim: '#FFF4E0', skin: '#E9B48F', hair: 'curls', hairColor: '#6B3A1E', acc: 'scarf', build: 'round', shoe: '#2B2357' },
  { id: 'lemon', outfit: '#F9DA4A', trim: '#3B2A00', skin: '#6E4530', hair: 'flat', hairColor: '#120D0B', acc: 'glasses', build: 'tall', shoe: '#2FA6B8' },
  { id: 'berry', outfit: '#D64A7B', trim: '#FFD4E3', skin: '#FCE0C8', hair: 'pony', hairColor: '#8A3A1C', acc: 'none', build: 'bean', shoe: '#1E1A3A' },
  { id: 'slate', outfit: '#6D7BFF', trim: '#FFFFFF', skin: '#B57A55', hair: 'buzz', hairColor: '#1A1210', acc: 'headphones', build: 'tall', shoe: '#FF6B57' },
  { id: 'clay', outfit: '#E07B39', trim: '#2A1A40', skin: '#F0BE96', hair: 'beanie', hairColor: '#7A1F3D', acc: 'scarf', build: 'round', shoe: '#2A1A40' },
];

// The featured contestant: gold jacket, star pin, little crown. Bigger and
// shinier in the arena.
export const STAR_DESIGN = {
  id: 'star', outfit: '#FFC23D', trim: '#2B1A6B', skin: '#E8B48C', hair: 'swoop', hairColor: '#3A2418',
  acc: 'crown', build: 'tall', shoe: '#2B1A6B', star: true,
};

export function pickDesign(takenIds, seedIndex = 0) {
  const free = DESIGNS.filter((d) => !takenIds.includes(d.id));
  const pool = free.length ? free : DESIGNS;
  return pool[seedIndex % pool.length];
}

export function designById(id) {
  if (id === 'star') return STAR_DESIGN;
  return DESIGNS.find((d) => d.id === id) || DESIGNS[0];
}
