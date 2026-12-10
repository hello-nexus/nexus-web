import { describe, expect, it } from 'vitest';
import { reportSpecsFrom } from './reportSpecs';
import type { SystemSpecs } from '../../../../hooks/useSystemSpecs';

const raw: SystemSpecs = {
  pcName: 'DESKTOP-ABC123',
  osBuild: 'Microsoft Windows 11 Pro (10.0.22631)',
  processor: 'AMD Ryzen 7 7800X3D',
  motherboard: 'ASUS ROG STRIX B650-E',
  memory: '32 GB DDR5-6000 (2 × 16 GB Corsair)',
  storage: '2 TB Samsung SSD 990 PRO + 1 TB WD Blue SN580',
  graphicsCard: 'AMD Radeon Graphics + NVIDIA GeForce RTX 4080',
  primaryGpu: 'NVIDIA GeForce RTX 4080',
  monitor: 'DELL U2723QE 3840×2160 @ 60 Hz',
  soundCard: 'Realtek Audio',
  networkCard: 'Intel I225-V 00:1A:2B:3C:4D:5E',
  hardwareIds: { drives: [{ vendor: 'Samsung', model: 'SSD 990 PRO' }] },
};

describe('reportSpecsFrom', () => {
  it('splits the joined GPU and storage lists and keeps the hardware fields', () => {
    expect(reportSpecsFrom(raw)).toEqual({
      cpu: 'AMD Ryzen 7 7800X3D',
      gpus: ['AMD Radeon Graphics', 'NVIDIA GeForce RTX 4080'],
      memory: '32 GB DDR5-6000 (2 × 16 GB Corsair)',
      motherboard: 'ASUS ROG STRIX B650-E',
      drives: ['2 TB Samsung SSD 990 PRO', '1 TB WD Blue SN580'],
      os: 'Microsoft Windows 11 Pro (10.0.22631)',
    });
  });

  it('never carries the PC name, network or sound cards, or part ids', () => {
    const text = JSON.stringify(reportSpecsFrom(raw));
    expect(text).not.toContain('DESKTOP-ABC123');
    expect(text).not.toContain('Realtek');
    expect(text).not.toContain('I225');
    expect(text).not.toContain('hardwareIds');
  });

  it('scrubs addresses, paths and the PC name out of a hardware string', () => {
    const specs = reportSpecsFrom({ ...raw, motherboard: 'Board 00:1A:2B:3C:4D:5E 192.168.1.20 C:\\Users\\sam\\x /Users/sam/y DESKTOP-ABC123' });
    expect(specs?.motherboard).toBe('Board');
  });

  it('removes the PC name only as a whole word', () => {
    const specs = reportSpecsFrom({ ...raw, pcName: 'GAM', motherboard: 'GAMING X GAM' });
    expect(specs?.motherboard).toBe('GAMING X');
  });

  it('is null with no specs or nothing usable', () => {
    expect(reportSpecsFrom(null)).toBeNull();
    expect(reportSpecsFrom({ ...raw, processor: '', graphicsCard: '', memory: '', motherboard: '', storage: '', osBuild: '' })).toBeNull();
  });
});
