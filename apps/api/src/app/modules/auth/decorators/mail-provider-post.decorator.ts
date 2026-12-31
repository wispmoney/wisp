import {SetMetadata} from '@nestjs/common';

export const MAIL_PROVIDER_POST_KEY = 'mailProviderPost';

export const MailProviderPost = () => SetMetadata(MAIL_PROVIDER_POST_KEY, true);
