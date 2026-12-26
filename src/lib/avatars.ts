import roseAvatar from '../assets/images/ustwo_avatar_rose_1798302472657.jpg';
import moonAvatar from '../assets/images/ustwo_avatar_moon_1798302474279.jpg';
import type { AvatarId } from '../shared/types.ts';

export interface AvatarOption {
  id: AvatarId;
  label: string;
  image?: string;
  gradient: string;
  accent: string;
}

export const AVATAR_OPTIONS: AvatarOption[] = [
  {
    id: 'rose-pebble',
    label: 'Rose Pebble',
    image: roseAvatar,
    gradient: 'radial-gradient(circle at 35% 30%, #f2c4cf, #6e293d 70%, #1d0a11)',
    accent: '#e5a0b2',
  },
  {
    id: 'pearl-moon',
    label: 'Pearl Moon',
    image: moonAvatar,
    gradient: 'radial-gradient(circle at 35% 30%, #faf2ef, #8f7e83 68%, #161114)',
    accent: '#f0e2de',
  },
  {
    id: 'burgundy-glass',
    label: 'Burgundy',
    gradient: 'radial-gradient(circle at 30% 25%, #b34f6c, #4b1526 68%, #12060a)',
    accent: '#d9899e',
  },
  {
    id: 'ivory-arch',
    label: 'Warm Ivory',
    gradient: 'radial-gradient(circle at 30% 25%, #fff7f3, #d2b6b0 66%, #4a3136)',
    accent: '#f4dfd8',
  },
  {
    id: 'blush-aura',
    label: 'Blush Mist',
    gradient: 'radial-gradient(circle at 35% 25%, #f5cbd5, #aa6378 68%, #281018)',
    accent: '#edb2c1',
  },
  {
    id: 'obsidian-halo',
    label: 'Velvet Ink',
    gradient: 'radial-gradient(circle at 30% 25%, #665058, #221419 65%, #070406)',
    accent: '#c9a6b0',
  },
];

export function getAvatarOption(id: AvatarId | undefined): AvatarOption {
  return AVATAR_OPTIONS.find((a) => a.id === id) ?? AVATAR_OPTIONS[0];
}
