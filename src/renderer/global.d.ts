import type { MyVideosApi } from '../shared/ipc';

declare global {
  interface Window {
    myVideosApi: MyVideosApi;
  }
}

export {};
