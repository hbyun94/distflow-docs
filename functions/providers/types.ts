import type {AskRequest, AskResponse} from '../types';

export interface AnswerProvider {
  answer(request: AskRequest): Promise<AskResponse>;
}
