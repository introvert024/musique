declare module 'yt-search' {
  export interface YtsThumbnail {
    url?: string;
  }

  export interface YtsAuthor {
    name?: string;
    url?: string;
  }

  export interface YtsVideoResult {
    type?: string;
    videoId: string;
    url?: string;
    title: string;
    description?: string;
    image?: string;
    thumbnail?: string;
    seconds?: number;
    timestamp?: string;
    duration?: {
      seconds?: number;
      timestamp?: string;
    };
    author?: YtsAuthor;
  }

  export interface YtsPlaylistItem {
    title: string;
    videoId: string;
    thumbnail?: string;
    author?: YtsAuthor;
    duration?: {
      seconds?: number;
      timestamp?: string;
    };
  }

  export interface YtsPlaylistSearchItem {
    type?: string;
    listId: string;
    url?: string;
    title: string;
    image?: string;
    thumbnail?: string;
    videoCount?: number;
    author?: YtsAuthor;
  }

  export interface YtsSearchResult {
    videos: YtsVideoResult[];
    playlists?: YtsPlaylistSearchItem[];
  }

  export interface YtsPlaylistResult {
    title?: string;
    listId?: string;
    videos?: YtsPlaylistItem[];
  }

  function yts(query: string): Promise<YtsSearchResult>;
  function yts(options: { query: string; pages?: number }): Promise<YtsSearchResult>;
  function yts(options: { videoId: string }): Promise<YtsVideoResult>;
  function yts(options: { listId: string }): Promise<YtsPlaylistResult>;

  export default yts;
}
