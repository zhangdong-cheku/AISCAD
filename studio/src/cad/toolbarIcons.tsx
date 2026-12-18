import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

function Iso({ children, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" {...props}>
      {children}
    </svg>
  );
}

export function IconOpen(props: IconProps) {
  return (
    <Iso {...props}>
      <polygon points="3,9 10,6 21,10 14,13" fill="#ffe8cc" stroke="#e67700" strokeWidth="1.1" />
      <polygon points="3,9 3,17 14,21 14,13" fill="#ffd8a8" stroke="#d9480f" strokeWidth="1.1" />
      <polygon points="14,13 14,21 21,18 21,10" fill="#ffa94d" stroke="#d9480f" strokeWidth="1.1" />
    </Iso>
  );
}

export function IconSave(props: IconProps) {
  return (
    <Iso {...props}>
      <polygon points="6,4 16,4 20,8 20,20 6,20" fill="#d3f9d8" stroke="#2b8a3e" strokeWidth="1.1" />
      <polygon points="9,4 9,9 16,9 16,4" fill="#ebfbee" stroke="#2b8a3e" strokeWidth="1" />
      <polygon points="8,13 18,13 18,20 8,20" fill="#69db7c" stroke="#2b8a3e" strokeWidth="1" />
    </Iso>
  );
}

export function IconCube(props: IconProps) {
  return (
    <Iso {...props}>
      <polygon points="12,3 21,8 12,13 3,8" fill="#d0ebff" stroke="#1971c2" strokeWidth="1.1" />
      <polygon points="12,13 21,8 21,16 12,21" fill="#4dabf7" stroke="#1864ab" strokeWidth="1.1" />
      <polygon points="12,13 3,8 3,16 12,21" fill="#74c0fc" stroke="#1864ab" strokeWidth="1.1" />
    </Iso>
  );
}

export function IconSolid(props: IconProps) {
  return (
    <Iso {...props}>
      <polygon points="12,3 21,8 12,13 3,8" fill="#c5f6fa" stroke="#0b7285" strokeWidth="1.1" />
      <polygon points="12,13 21,8 21,16 12,21" fill="#22b8cf" stroke="#0b7285" strokeWidth="1.1" />
      <polygon points="12,13 3,8 3,16 12,21" fill="#66d9e8" stroke="#0b7285" strokeWidth="1.1" />
      <circle cx="12" cy="12" r="2.2" fill="#0b7285" />
    </Iso>
  );
}

export function IconBoolean(props: IconProps) {
  return (
    <Iso {...props}>
      <polygon points="8,6 16,3 20,6 12,9" fill="#d3f9d8" stroke="#2b8a3e" strokeWidth="1" />
      <polygon points="8,6 8,14 12,17 12,9" fill="#8ce99a" stroke="#2b8a3e" strokeWidth="1" />
      <polygon points="12,9 12,17 20,14 20,6" fill="#51cf66" stroke="#2b8a3e" strokeWidth="1" />
      <polygon points="10,11 15,14 18,12 13,9" fill="#fff4e6" stroke="#e67700" strokeWidth="1" />
    </Iso>
  );
}

export function IconExport(props: IconProps) {
  return (
    <Iso {...props}>
      <polygon points="5,12 12,8 19,12 12,16" fill="#d0ebff" stroke="#1971c2" strokeWidth="1.1" />
      <polygon points="5,12 5,17 12,21 12,16" fill="#74c0fc" stroke="#1864ab" strokeWidth="1.1" />
      <polygon points="12,16 12,21 19,17 19,12" fill="#4dabf7" stroke="#1864ab" strokeWidth="1.1" />
      <path d="M12 3v6M9.5 6.5 12 9l2.5-2.5" fill="none" stroke="#1864ab" strokeWidth="1.4" strokeLinecap="round" />
    </Iso>
  );
}

export function IconExamples(props: IconProps) {
  return (
    <Iso {...props}>
      <polygon points="8,8 14,5 18,7.5 12,10.5" fill="#fff3bf" stroke="#e67700" strokeWidth="1" />
      <polygon points="8,8 8,12 12,14.5 12,10.5" fill="#ffd43b" stroke="#e67700" strokeWidth="1" />
      <polygon points="12,10.5 12,14.5 18,11.5 18,7.5" fill="#fab005" stroke="#e67700" strokeWidth="1" />
      <polygon points="6,12 12,9 16,11.5 10,14.5" fill="#d0ebff" stroke="#1971c2" strokeWidth="1" />
      <polygon points="6,12 6,16 10,18.5 10,14.5" fill="#74c0fc" stroke="#1864ab" strokeWidth="1" />
      <polygon points="10,14.5 10,18.5 16,15.5 16,11.5" fill="#4dabf7" stroke="#1864ab" strokeWidth="1" />
    </Iso>
  );
}

export function IconScript(props: IconProps) {
  return (
    <Iso {...props}>
      <polygon points="5,6 15,4 19,7 9,9" fill="#e5dbff" stroke="#5f3dc4" strokeWidth="1" />
      <polygon points="5,6 5,18 9,20 9,9" fill="#b197fc" stroke="#5f3dc4" strokeWidth="1" />
      <polygon points="9,9 9,20 19,17 19,7" fill="#9775fa" stroke="#5f3dc4" strokeWidth="1" />
      <path d="M11 12h5M11 15h4" stroke="#fff" strokeWidth="1" strokeLinecap="round" />
    </Iso>
  );
}

export function IconAi(props: IconProps) {
  return (
    <Iso {...props}>
      <polygon points="12,4 18,8 12,12 6,8" fill="#f3d9fa" stroke="#9c36b5" strokeWidth="1.1" />
      <polygon points="12,12 18,8 18,15 12,19" fill="#da77f2" stroke="#862e9c" strokeWidth="1.1" />
      <polygon points="12,12 6,8 6,15 12,19" fill="#e599f7" stroke="#862e9c" strokeWidth="1.1" />
    </Iso>
  );
}
