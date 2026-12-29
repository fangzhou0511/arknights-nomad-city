self.onmessage = () => {
  const request = indexedDB.open("shell-probe", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("state");
  request.onerror = () => postMessage(request.error.message);
  request.onsuccess = () => {
    const db = request.result;
    const tx = db.transaction("state", "readwrite");
    const store = tx.objectStore("state");
    const value = store.get("visits");
    let count;
    value.onsuccess = () => {
      count = (value.result || 0) + 1;
      store.put(count, "visits");
    };
    tx.oncomplete = () => postMessage(count);
    tx.onabort = () => postMessage("IndexedDB 写入失败");
    db.close();
  };
};
