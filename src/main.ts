import {bootstrapApplication} from '@angular/platform-browser';
import {DuelApp} from './app/duel-app';
import {appConfig} from './app/app.config';

bootstrapApplication(DuelApp, appConfig).catch((err) => console.error(err));
