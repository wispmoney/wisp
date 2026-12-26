import {useRouter} from '@tanstack/react-router';

declare module '@tanstack/react-router' {
  interface HistoryState {
    typedEmail?: string;
  }
}

export function useTypedEmail() {
  const {history} = useRouter();
  return {
    typed: history.location.state.typedEmail,
    keep: (typedEmail: string | undefined) => {
      const {href, state} = history.location;
      history.replace(href, {...state, typedEmail});
      history.flush();
    },
  };
}
