import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Cell } from '../types';

export interface NotebookMeta {
    id: string;
    title: string;
    createdAt: number;
    updatedAt: number;
}

export interface NotebookContent {
    id: string;
    cells: Cell[];
}

interface LogosCalcDB extends DBSchema {
    meta: {
        key: string;
        value: NotebookMeta;
    };
    notebooks: {
        key: string;
        value: NotebookContent;
    };
}

const DB_NAME = 'logos-calc-db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<LogosCalcDB>> | null = null;

export const getDB = () => {
    if (!dbPromise) {
        dbPromise = openDB<LogosCalcDB>(DB_NAME, DB_VERSION, {
            upgrade(db) {
                db.createObjectStore('meta', { keyPath: 'id' });
                db.createObjectStore('notebooks', { keyPath: 'id' });
            },
        });
    }
    return dbPromise;
};

export const storage = {
    async getAllMeta(): Promise<NotebookMeta[]> {
        const db = await getDB();
        return db.getAll('meta');
    },

    async getNotebook(id: string): Promise<NotebookContent | undefined> {
        const db = await getDB();
        return db.get('notebooks', id);
    },

    async saveNotebook(meta: NotebookMeta, content: NotebookContent): Promise<void> {
        const db = await getDB();
        const tx = db.transaction(['meta', 'notebooks'], 'readwrite');
        await Promise.all([
            tx.objectStore('meta').put(meta),
            tx.objectStore('notebooks').put(content),
            tx.done
        ]);
    },

    /**
     * Saves the cells of an existing notebook. The stored title wins over the given one, so that a
     * save based on out-of-date meta cannot undo a rename.
     */
    async saveCells(meta: NotebookMeta, cells: Cell[]): Promise<void> {
        const db = await getDB();
        const tx = db.transaction(['meta', 'notebooks'], 'readwrite');
        const stored = await tx.objectStore('meta').get(meta.id);
        await Promise.all([
            tx.objectStore('meta').put(stored ? { ...meta, title: stored.title } : meta),
            tx.objectStore('notebooks').put({ id: meta.id, cells }),
            tx.done
        ]);
    },

    /**
     * Updates one cell of a stored notebook in a single transaction, so that it cannot overwrite a
     * save made in between. Resolves to the new meta, or undefined when the notebook is gone.
     */
    async patchCell(notebookId: string, cellId: string, patch: Partial<Cell>): Promise<NotebookMeta | undefined> {
        const db = await getDB();
        const tx = db.transaction(['meta', 'notebooks'], 'readwrite');
        const meta = await tx.objectStore('meta').get(notebookId);
        const content = await tx.objectStore('notebooks').get(notebookId);
        if (!meta || !content) {
            await tx.done;
            return undefined;
        }
        const updated = { ...meta, updatedAt: Date.now() };
        const cells = content.cells.map((c) => (c.id === cellId ? { ...c, ...patch, isExecuting: false } : c));
        await Promise.all([
            tx.objectStore('meta').put(updated),
            tx.objectStore('notebooks').put({ id: notebookId, cells }),
            tx.done
        ]);
        return updated;
    },

    async deleteNotebook(id: string): Promise<void> {
        const db = await getDB();
        const tx = db.transaction(['meta', 'notebooks'], 'readwrite');
        await Promise.all([
            tx.objectStore('meta').delete(id),
            tx.objectStore('notebooks').delete(id),
            tx.done
        ]);
    },

    async updateMeta(meta: NotebookMeta): Promise<void> {
        const db = await getDB();
        await db.put('meta', meta);
    },

    async clearAllData(): Promise<void> {
        const db = await getDB();
        const tx = db.transaction(['meta', 'notebooks'], 'readwrite');
        await Promise.all([
            tx.objectStore('meta').clear(),
            tx.objectStore('notebooks').clear(),
            tx.done
        ]);
    }
};


