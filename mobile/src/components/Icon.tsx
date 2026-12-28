import type { ColorValue } from 'react-native';
import Svg, { Path } from 'react-native-svg';

const PATHS = {
  map: 'M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21zM12 7a2.5 2.5 0 1 0 0 5a2.5 2.5 0 0 0 0-5z',
  squad:
    'M9 4.500a3.500 3.500 0 1 0 0 7a3.500 3.500 0 0 0 0-7zM2.500 20c0-4 3-6 6.500-6s6.500 2 6.500 6M16 5a3.500 3.500 0 0 1 0 6.500M18 14.500c2.200.8 3.500 2.700 3.500 5.500',
  record:
    'M15 2.500a2 2 0 1 0 0 4a2 2 0 0 0 0-4zM6 10l4-3 4 2-3 5 4 3v5M11 14l-2 3H5M14 9l2 3h4',
  history: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM12 7v5l3.500 2',
  you: 'M12 4a4 4 0 1 0 0 8a4 4 0 0 0 0-8zM4.500 20.500c0-4 3.300-6 7.500-6s7.500 2 7.500 6',
  locate: 'M12 6a6 6 0 1 0 0 12a6 6 0 0 0 0-12zM12 2v4M12 18v4M2 12h4M18 12h4',
} as const;

export type IconName = keyof typeof PATHS;

export const Icon = ({ name, color, size = 24 }: { name: IconName; color: ColorValue; size?: number }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d={PATHS[name]}
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);
