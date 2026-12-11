import { describe, expect, it } from 'vitest';
import { eyeFromPose, parsePoseFrame, POSE_MAX_OFF_AXIS_RAD, rotateByQuat, type Quat } from './phonePose';

const IDENTITY: Quat = [0, 0, 0, 1];
const yaw = (deg: number): Quat => { const h = (deg * Math.PI) / 360; return [0, Math.sin(h), 0, Math.cos(h)]; };
const pitch = (deg: number): Quat => { const h = (deg * Math.PI) / 360; return [Math.sin(h), 0, 0, Math.cos(h)]; };
const roll = (deg: number): Quat => { const h = (deg * Math.PI) / 360; return [0, 0, Math.sin(h), Math.cos(h)]; };

describe('parsePoseFrame', () => {
  it('reads the contract frame and normalizes q', () => {
    expect(parsePoseFrame('{"seq":1,"ts":5,"q":[0,0,0,2]}')?.q).toEqual([0, 0, 0, 1]);
  });

  it('rejects anything that is not four finite numbers', () => {
    expect(parsePoseFrame('nope')).toBeNull();
    expect(parsePoseFrame('{"q":[0,0,0]}')).toBeNull();
    expect(parsePoseFrame('{"q":[0,0,"a",1]}')).toBeNull();
    expect(parsePoseFrame('{"q":[0,0,0,0]}')).toBeNull();
    expect(parsePoseFrame('{"seq":1}')).toBeNull();
  });

  it('carries the sender timestamp, or NaN without one', () => {
    expect(parsePoseFrame('{"ts":1234.5,"q":[0,0,0,1]}')).toEqual({ q: [0, 0, 0, 1], ts: 1234.5 });
    expect(parsePoseFrame('{"q":[0,0,0,1]}')?.ts).toBeNaN();
  });
});

describe('eyeFromPose', () => {
  it('stays finite and in front when the phone faces straight away', () => {
    expect(eyeFromPose([1, 0, 0, 0], 12)).toEqual({ x: 0, y: 0, z: 12 });
    expect(eyeFromPose([0, 1, 0, 0], 12)).toEqual({ x: 0, y: 0, z: 12 });
  });

  it('puts the eye on the display normal at identity', () => {
    expect(eyeFromPose(IDENTITY, 12)).toEqual({ x: 0, y: 0, z: 12 });
  });

  it('is unmoved by roll about the camera axis', () => {
    const e = eyeFromPose(roll(70), 12);
    expect(e.x).toBeCloseTo(0, 9);
    expect(e.y).toBeCloseTo(0, 9);
    expect(e.z).toBeCloseTo(12, 9);
  });

  it('keeps the viewing distance while the phone swings around the display', () => {
    const e = eyeFromPose(yaw(30), 12);
    expect(Math.hypot(e.x, e.y, e.z)).toBeCloseTo(12, 9);
    expect(e.x).toBeCloseTo(6, 9);
  });

  it('moves up when pitched up, in the display frame', () => {
    expect(eyeFromPose(pitch(-20), 10).y).toBeGreaterThan(0);
    expect(eyeFromPose(pitch(20), 10).y).toBeLessThan(0);
  });

  it('holds the eye at the limit instead of passing beside or behind the display', () => {
    const e = eyeFromPose(yaw(120), 12);
    expect(e.z).toBeGreaterThan(0);
    expect(Math.atan2(Math.hypot(e.x, e.y), e.z)).toBeCloseTo(POSE_MAX_OFF_AXIS_RAD, 9);
    expect(e.x).toBeGreaterThan(0);
  });
});

describe('rotateByQuat', () => {
  it('turns +z toward +x for a positive yaw', () => {
    const v = rotateByQuat(yaw(90), { x: 0, y: 0, z: 1 });
    expect(v.x).toBeCloseTo(1, 9);
    expect(v.z).toBeCloseTo(0, 9);
  });
});
