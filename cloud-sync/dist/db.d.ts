import { type Db } from 'mongodb';
export declare function connectDatabase(uri?: string): Promise<Db>;
export declare function getDb(): Db;
export declare function closeDatabase(): Promise<void>;
