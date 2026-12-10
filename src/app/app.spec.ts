import {TestBed} from '@angular/core/testing';
import {DuelApp} from './duel-app';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DuelApp],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(DuelApp);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });
});
