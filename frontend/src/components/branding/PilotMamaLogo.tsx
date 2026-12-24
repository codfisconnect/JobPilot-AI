import React from 'react';
import './PilotMamaLogo.css';

interface PilotMamaLogoProps {
  variant?: 'full' | 'icon';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const PilotMamaLogo: React.FC<PilotMamaLogoProps> = ({
  variant = 'full',
  size = 'md',
  className = ''
}) => {

  if (variant === 'icon') {
    const iconSrc = '/brand/pilot-mama-icon-light.webp';

    return (
      <img
        src={iconSrc}
        alt="Pilot Mama"
        className={`pilot-mama-icon size-${size} ${className}`}
        width={256}
        height={256}
        loading="eager"
      />
    );
  }

  const logoSrc = '/brand/pilot-mama-logo-light.webp';

  return (
    <div className={`pilot-mama-logo-wrap size-${size} ${className}`}>
      <img
        src={logoSrc}
        alt="Pilot Mama — AI Job Application Copilot"
        className="pilot-mama-logo-img logo-light-mode"
        width={1024}
        height={239}
        loading="eager"
      />
    </div>
  );
};
