import { describe, it, expect, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useInstallApp, __test } from '../useInstallApp';
import { UA, setBrowser, resetBrowser, fireInstallPrompt } from './installTestEnv';

afterEach(() => {
  __test.reset();
  resetBrowser();
});

describe('useInstallApp', () => {
  it('keeps the browser install event and promptInstall() opens its dialog', async () => {
    setBrowser(UA.desktopChrome);
    const { result } = renderHook(() => useInstallApp());
    expect(result.current.canInstall).toBe(false);

    const event = fireInstallPrompt();
    expect(event.defaultPrevented).toBe(true); // no automatic browser banner
    expect(result.current.canInstall).toBe(true);
    expect(result.current.platform).toBe('desktop');

    await act(() => result.current.promptInstall());
    expect(event.prompt).toHaveBeenCalledTimes(1);
    expect(result.current.instructionsOpen).toBe(false);
  });

  it('reports installed (and offers nothing) when running as the installed app', () => {
    setBrowser(UA.android, { standalone: true });
    const { result } = renderHook(() => useInstallApp());
    fireInstallPrompt();
    expect(result.current.isInstalled).toBe(true);
    expect(result.current.canInstall).toBe(false);
  });

  it('iPhone Safari: canInstall without an install event, and promptInstall() opens the instructions', async () => {
    setBrowser(UA.iphoneSafari);
    const { result } = renderHook(() => useInstallApp());
    expect(result.current.platform).toBe('ios');
    expect(result.current.iosSafari).toBe(true);
    expect(result.current.canInstall).toBe(true);

    await act(() => result.current.promptInstall());
    expect(result.current.instructionsOpen).toBe(true);
    act(() => result.current.closeInstructions());
    expect(result.current.instructionsOpen).toBe(false);
  });

  it('a browser that cannot install (desktop Firefox) gets canInstall false', () => {
    setBrowser(UA.desktopFirefox);
    const { result } = renderHook(() => useInstallApp());
    expect(result.current.canInstall).toBe(false);
    expect(result.current.isInstalled).toBe(false);
  });
});
