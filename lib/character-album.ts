// 合照按角色索引，进入合照机时才读取。
export type AlbumItem = { id: string; characterId: string; pose: string; url: string; at: number };

function album<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("float-journal-album", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("photos", { keyPath: "id" }).createIndex("owner", "characterId");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("photos", mode);
      tx.onabort = () => reject(tx.error ?? new Error("相册操作失败"));
      const req = run(tx.objectStore("photos"));
      tx.oncomplete = () => resolve(req.result);
      db.close();
    };
  });
}

export async function loadAlbum(characterId: string): Promise<AlbumItem[]> {
  const items = await album("readonly", s => s.index("owner").getAll(characterId));
  return items.sort((a, b) => b.at - a.at);
}

export const addAlbumItem = (item: AlbumItem) => album("readwrite", s => s.put(item));
export const removeAlbumItem = (id: string) => album("readwrite", s => s.delete(id));
