/** Where a form reports an outcome: the classic forms pass react-hot-toast, V3 shows it inline. */
export interface Notify {
  success: (message: string) => void;
  error: (message: string) => void;
}
